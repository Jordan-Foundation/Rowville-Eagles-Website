import type { Payload } from 'payload'
import type { SelectionEntry, SelectionRound, TrialFollowup, TrialGroup, TrialSession, User } from '@/payload-types'
import { sendEmail } from '../lib/email'
import { emailLayout, esc } from '../lib/email-templates'
import { formatDate } from '../lib/format'
import { siteUrl } from '../lib/payments'
import { localToUtc, localYmd } from '../lib/time'
import { makeFollowToken, readFollowToken } from '../lib/follow-up-token'
import { groupLabel } from '../lib/age-groups'
import { playingYear } from './board'
import { isTrialist } from './flow'
import {
  attendanceComplete,
  bodyHtml,
  classify,
  DEFAULT_BOOKLET_NOTE,
  DEFAULT_POST_TRIAL,
  familyBatches,
  interestStep,
  merge,
  postTrialSendAt,
  reminderBody,
  reminderText,
  remindersDue,
  selectionChip,
  selectionProgress,
  type GroupPlayer,
  type ReminderKey,
} from './trial-groups'

/**
 * Trial groups (server): after-trial emails, the families' "still interested?" answers, selection progress, the
 * outcome release on the decision date and Management reminders. Management actions check the role first.
 */

const q = { overrideAccess: true } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
export class TrialGroupError extends Error {}

export const dayLabel = (ymd: string) => formatDate(localToUtc(ymd, '12:00').toISOString(), { weekday: 'long', day: 'numeric', month: 'long' })
export const dueLabel = (g: Pick<TrialGroup, 'dueYmd'>) => (g.dueYmd ? `${formatDate(localToUtc(g.dueYmd, '12:00').toISOString(), { weekday: 'short', day: 'numeric', month: 'short' })} 11:59pm` : '—')

export async function trialSettings(p: Payload) {
  const s = await p.findGlobal({ slug: 'trial-settings', depth: 0, ...q }).catch(() => null)
  const t = (s?.templates ?? {}) as Partial<typeof DEFAULT_POST_TRIAL>
  const pick = (k: keyof typeof DEFAULT_POST_TRIAL) => (t[k] && String(t[k]).trim() ? String(t[k]) : DEFAULT_POST_TRIAL[k])
  return {
    selectionDays: s?.selectionDays ?? 7,
    emailHour: s?.emailHour ?? 19,
    emailDelayHours: s?.emailDelayHours ?? 2,
    outcomeTime: s?.outcomeTime || '09:00',
    reminderTime: s?.reminderTime || '09:00',
    xAfternoonTime: s?.xAfternoonTime || '15:00',
    remindersOff: (s?.remindersOff ?? []) as string[],
    coachesSeeContacts: Boolean(s?.coachesSeeContacts),
    booklet: (s?.booklet && typeof s.booklet === 'object' ? s.booklet.id : (s?.booklet as number | null | undefined)) ?? null,
    bookletNote: s?.bookletNote?.trim() || DEFAULT_BOOKLET_NOTE,
    templates: Object.fromEntries((Object.keys(DEFAULT_POST_TRIAL) as (keyof typeof DEFAULT_POST_TRIAL)[]).map((k) => [k, pick(k)])) as typeof DEFAULT_POST_TRIAL,
  }
}

async function clubPhone(p: Payload) {
  const s = await p.findGlobal({ slug: 'site-settings', depth: 0, ...q }).catch(() => null)
  return s?.phone || '0495 101 515'
}

// ── Groups & players ─────────────────────────────────────────────────────────

export async function groupsForRound(p: Payload, roundId: number) {
  const { docs } = await p.find({ collection: 'trial-groups', where: { round: { equals: roundId } }, sort: 'firstTrialAt', limit: 200, depth: 1, ...q, pagination: false })
  return docs
}

export async function groupsOfSession(p: Payload, sessionId: number) {
  const { docs } = await p.find({ collection: 'trial-groups', where: { sessions: { contains: sessionId } }, limit: 20, depth: 0, ...q, pagination: false })
  return docs
}

const sessionIds = (g: Pick<TrialGroup, 'sessions'>) => (g.sessions ?? []).map((s) => rel(s)!).filter(Boolean)

/** Everyone registered for one of the group's nights, whether they attended any, and their entry. */
export async function groupPlayers(p: Payload, g: TrialGroup) {
  const ids = sessionIds(g)
  if (!ids.length) return []
  const { docs: invites } = await p.find({ collection: 'trial-invites', where: { session: { in: ids } }, limit: 5000, depth: 0, ...q, pagination: false })
  const byEntry = new Map<number, boolean>()
  for (const i of invites) byEntry.set(rel(i.entry)!, (byEntry.get(rel(i.entry)!) ?? false) || Boolean(i.attended))
  if (!byEntry.size) return []
  const { docs: entries } = await p.find({ collection: 'selection-entries', where: { id: { in: [...byEntry.keys()] } }, limit: 5000, depth: 1, ...q, pagination: false })
  return entries.map((e) => ({ e: e as SelectionEntry, attended: byEntry.get(e.id) ?? false }))
}

const toGroupPlayer = ({ e, attended }: { e: SelectionEntry; attended: boolean }): GroupPlayer => ({ id: e.id, status: e.status, attended, email: e.contact.email, parent: e.contact.firstName, player: e.player.firstName })

/** A trialist is decided once they have an outcome (successful / unsuccessful / another trial) or have left. */
export const decided = (e: SelectionEntry) => !isTrialist(e) || Boolean(e.needsAnotherTrial)

export async function progressOf(p: Payload, g: TrialGroup) {
  const players = await groupPlayers(p, g)
  return { players, ...selectionProgress(players.map(({ e, attended }) => ({ attended, decided: decided(e) }))) }
}

// ── Attendance complete → after-trial emails ─────────────────────────────────

/** Re-check a group after attendance changes: when complete, queue the after-trial emails. */
export async function checkComplete(p: Payload, g: TrialGroup, now = new Date()) {
  if (g.attendanceCompleteAt) return g
  const { docs: sessions } = await p.find({ collection: 'trial-sessions', where: { id: { in: sessionIds(g) } }, limit: 50, depth: 0, ...q, pagination: false })
  if (!attendanceComplete(sessions, g.manualCompleteAt)) return g
  const s = await trialSettings(p)
  const status = g.postTrial?.status === 'held' || g.postTrial?.status === 'sent' ? g.postTrial.status : 'queued'
  return p.update({ collection: 'trial-groups', id: g.id, ...q, depth: 0, data: { attendanceCompleteAt: now.toISOString(), postTrial: { status, sendAt: postTrialSendAt(now, { hour: s.emailHour, delayHours: s.emailDelayHours }), sentAt: g.postTrial?.sentAt ?? null } } })
}

/** "Attendance done" on a night's tick list (or undone). */
export async function markSessionDone(p: Payload, sessionId: number, by: User, done = true) {
  await p.update({ collection: 'trial-sessions', id: sessionId, ...q, data: { attendanceDoneAt: done ? new Date().toISOString() : null, attendanceDoneBy: done ? by.id : null } })
  for (const g of await groupsOfSession(p, sessionId)) if (done) await checkComplete(p, g)
}

/** "Mark trials complete" (e.g. a night was cancelled). */
export async function markGroupComplete(p: Payload, groupId: number, by: User) {
  const g = await p.update({ collection: 'trial-groups', id: groupId, ...q, depth: 0, data: { manualCompleteAt: new Date().toISOString(), manualCompleteBy: by.id } })
  return checkComplete(p, g)
}

function interestLinks(followupId: number) {
  const t = makeFollowToken(`TF-${followupId}`)
  return { yes: `${siteUrl()}/trials/still-interested/${t}?a=yes`, no: `${siteUrl()}/trials/still-interested/${t}?a=no` }
}
export const readInterestToken = (token: string) => {
  const ref = readFollowToken(token)
  const m = ref?.match(/^TF-(\d+)$/)
  return m ? Number(m[1]) : null
}

function buttons(links: { yes: string; no: string }) {
  const b = (href: string, label: string, solid: boolean) => `<a href="${href}" style="display:inline-block;margin:0 8px 8px 0;padding:13px 22px;border-radius:999px;font:bold 15px Arial,sans-serif;text-decoration:none;${solid ? 'background:#f1cb22;color:#141000' : 'border:2px solid #0f2a55;color:#0f2a55'}">${label}</a>`
  return `<p style="margin:0 0 6px">${b(links.yes, 'Yes, I’m still interested', true)}${b(links.no, 'No longer interested', false)}</p><p style="margin:0 0 14px;font-size:13px">“Yes” shows you the next trials you can come to.</p>`
}

/** Subject + HTML for one family's email (preview uses placeholder links). */
export async function renderPostTrial(p: Payload, g: TrialGroup, batch: { kind: 'attended' | 'missed'; parent: string; names: string }, o: { links?: { yes: string; no: string }; reminder?: boolean } = {}) {
  const s = await trialSettings(p)
  const vars = { parent_first_name: batch.parent, player_names: batch.names, group_name: g.name, decision_date: g.decisionYmd ? dayLabel(g.decisionYmd) : 'soon', club_phone: await clubPhone(p) }
  const t = s.templates
  const subject = merge(batch.kind === 'attended' ? t.attendedSubject : o.reminder ? t.missedReminderSubject : t.missedSubject, vars)
  const raw = batch.kind === 'attended' ? t.attendedBody : o.reminder ? reminderBody(t.missedBody, t.missedReminderFirstLine) : t.missedBody
  const html = bodyHtml(merge(raw, { ...vars, buttons: '{{buttons}}' }), batch.kind === 'missed' ? buttons(o.links ?? { yes: '#', no: '#' }) : '')
  const prefs = `<p style="margin:16px 0 0;font-size:12px">Manage your email preferences: <a href="${siteUrl()}/account/preferences">${siteUrl().replace(/^https?:\/\//, '')}/account/preferences</a></p>`
  return { subject, html: emailLayout('club', [{ heading: batch.kind === 'attended' ? 'Thanks for coming' : o.reminder ? 'Still keen to join?' : 'We missed you at trials', intro: '', after: html + prefs }]) }
}

/** Who'd get which email right now (recalculated from attendance until it's sent). */
export async function postTrialBatches(p: Payload, g: TrialGroup) {
  return familyBatches(classify((await groupPlayers(p, g)).map(toGroupPlayer)))
}

/** Send the after-trial emails for a group (the scheduled send, or "Send now"). One email per family per kind. */
export async function sendPostTrial(p: Payload, groupId: number, now = new Date()) {
  const g = (await p.findByID({ collection: 'trial-groups', id: groupId, depth: 0, ...q })) as TrialGroup
  if (g.postTrial?.status === 'sent') return { sent: 0 }
  // Claim it so two runs can't both send
  const claimed = await p.update({ collection: 'trial-groups', where: { id: { equals: g.id }, 'postTrial.status': { in: ['queued', 'held'] } }, ...q, depth: 0, data: { postTrial: { status: 'sent', sentAt: now.toISOString(), sendAt: g.postTrial?.sendAt ?? null } } })
  if (!claimed.docs.length) return { sent: 0 }
  const players = await groupPlayers(p, g)
  const entryOf = new Map(players.map((x) => [x.e.id, x.e]))
  let sent = 0
  for (const b of await postTrialBatches(p, g)) {
    // One follow-up row per player (the email names them all); the first row's token answers for the family
    const rows: TrialFollowup[] = []
    for (const id of b.ids) rows.push(await p.create({ collection: 'trial-followups', ...q, data: { group: g.id, entry: id, playerName: `${entryOf.get(id)?.player.firstName ?? ''} ${entryOf.get(id)?.player.lastName ?? ''}`.trim(), kind: b.kind, sentAt: now.toISOString() } }))
    const m = await renderPostTrial(p, g, b, { links: interestLinks(rows[0].id) })
    const first = entryOf.get(b.ids[0])
    if (await sendEmail(p, { to: b.email, subject: m.subject, html: m.html, sender: 'club', userId: rel(first?.account) ?? undefined })) sent++
    const { audit } = await import('./v2')
    for (const id of b.ids) await audit(p, { round: rel(g.round), entry: id, action: 'post-trial-email', summary: `${b.kind === 'attended' ? '“Thanks for coming”' : '“We missed you”'} email sent (${g.name})` })
  }
  return { sent }
}

export async function setPostTrialStatus(p: Payload, groupId: number, status: 'held' | 'queued') {
  const g = (await p.findByID({ collection: 'trial-groups', id: groupId, depth: 0, ...q })) as TrialGroup
  if (g.postTrial?.status === 'sent') throw new TrialGroupError('These emails have already gone.')
  await p.update({ collection: 'trial-groups', id: groupId, ...q, data: { postTrial: { ...g.postTrial, status } } })
}

/** Emails that no longer match attendance (e.g. "did not attend" sent, now marked present). */
export async function mismatches(p: Payload, g: TrialGroup) {
  const { docs } = await p.find({ collection: 'trial-followups', where: { group: { equals: g.id } }, limit: 2000, depth: 0, ...q, pagination: false })
  const now = new Map((await groupPlayers(p, g)).map((x) => [x.e.id, x.attended ? 'attended' : 'missed']))
  return docs.filter((f) => now.has(rel(f.entry)!) && now.get(rel(f.entry)!) !== f.kind).map((f) => ({ f, should: now.get(rel(f.entry)!) as 'attended' | 'missed' }))
}

/** Send the correct email to one player whose attendance changed after the emails went. */
export async function resendCorrect(p: Payload, followupId: number) {
  const f = await p.findByID({ collection: 'trial-followups', id: followupId, depth: 1, ...q })
  const g = f.group as TrialGroup
  const e = f.entry as SelectionEntry
  const row = (await groupPlayers(p, g)).find((x) => x.e.id === e.id)
  if (!row) throw new TrialGroupError('This player is no longer in the group.')
  const kind = row.attended ? 'attended' : 'missed'
  if (kind === f.kind) return { sent: false }
  const doc = await p.update({ collection: 'trial-followups', id: f.id, ...q, depth: 0, data: { kind, resentAt: new Date().toISOString(), response: null, respondedAt: null, reminderAt: null } })
  const m = await renderPostTrial(p, g, { kind, parent: e.contact.firstName, names: e.player.firstName }, { links: interestLinks(doc.id) })
  await sendEmail(p, { to: e.contact.email, subject: m.subject, html: m.html, sender: 'club', userId: rel(e.account) ?? undefined })
  const { audit } = await import('./v2')
  await audit(p, { round: rel(g.round), entry: e.id, action: 'post-trial-email', summary: `Corrected after-trial email sent (${kind === 'attended' ? '“Thanks for coming”' : '“We missed you”'})` })
  return { sent: true }
}

// ── "Still interested?" ──────────────────────────────────────────────────────

/** The family's follow-up rows (siblings named in the same email answer together). */
async function familyRows(p: Payload, followupId: number) {
  const f = await p.findByID({ collection: 'trial-followups', id: followupId, depth: 1, ...q, disableErrors: true })
  if (!f || f.kind !== 'missed') return null
  const e = f.entry as SelectionEntry
  const { docs } = await p.find({ collection: 'trial-followups', where: { group: { equals: rel(f.group) }, kind: { equals: 'missed' } }, limit: 500, depth: 1, ...q, pagination: false })
  const mine = docs.filter((x) => (x.entry as SelectionEntry).contact.email.trim().toLowerCase() === e.contact.email.trim().toLowerCase())
  return { f, group: f.group as TrialGroup, rows: mine }
}

/** Upcoming trials a player could book (their age group, not closed, not already booked). */
export async function upcomingFor(p: Payload, e: SelectionEntry, now = new Date()) {
  const { docs } = await p.find({ collection: 'trial-sessions', where: { start: { greater_than: now.toISOString() }, status: { not_equals: 'closed' }, birthYears: { contains: playingYear(e) } }, sort: 'start', limit: 10, depth: 0, ...q, pagination: false })
  const { docs: mine } = await p.find({ collection: 'trial-invites', where: { entry: { equals: e.id } }, limit: 50, depth: 0, ...q, pagination: false })
  const have = new Set(mine.map((i) => rel(i.session)))
  return docs.filter((s) => !have.has(s.id) && (s.program ?? 'eagles') === (e.kind === 'tournament' ? 'rfa' : 'eagles'))
}

export async function interestPage(p: Payload, followupId: number) {
  const fam = await familyRows(p, followupId)
  if (!fam) return null
  const players = await Promise.all(fam.rows.map(async (r) => ({ row: r, e: r.entry as SelectionEntry, trials: await upcomingFor(p, r.entry as SelectionEntry) })))
  return { group: fam.group, players }
}

/** "Yes, I'm still interested" (recorded when the page opens). */
export async function answerYes(p: Payload, followupId: number) {
  const fam = await familyRows(p, followupId)
  if (!fam) return
  for (const r of fam.rows) if (r.response !== 'yes') await p.update({ collection: 'trial-followups', id: r.id, ...q, data: { response: 'yes', respondedAt: new Date().toISOString() } })
}

/** One tap: book a player into an upcoming trial. */
export async function bookTrial(p: Payload, followupId: number, entryId: number, sessionId: number) {
  const fam = await familyRows(p, followupId)
  const row = fam?.rows.find((r) => rel(r.entry) === entryId)
  if (!row) throw new TrialGroupError('This link isn’t valid for that player.')
  const e = row.entry as SelectionEntry
  const session = (await upcomingFor(p, e)).find((s) => s.id === sessionId)
  if (!session) throw new TrialGroupError('That trial is no longer available — please choose another.')
  const { ensureInvite, audit } = await import('./v2')
  await ensureInvite(p, { entry: e.id, session: session.id, source: 'booked' })
  if (e.status === 'interested') await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { status: 'trial-booked' } })
  await p.update({ collection: 'trial-followups', id: row.id, ...q, data: { response: 'yes', respondedAt: row.respondedAt ?? new Date().toISOString(), bookedSession: session.id } })
  await audit(p, { round: rel(e.round), entry: e.id, action: 'trial-booked', summary: `${e.player.firstName} ${e.player.lastName} booked ${session.title} from the “still interested?” email` })
  const html = emailLayout('club', [{ heading: `${e.player.firstName}’s trial is booked`, intro: `Hi ${esc(e.contact.firstName)} — see you there!`, rows: [['When', formatDate(session.start, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })], ['Where', session.location || '208 Dandelion Drive, Rowville']], after: session.whatToBring ? `<strong>What to bring:</strong> ${esc(session.whatToBring)}` : undefined }])
  await sendEmail(p, { to: e.contact.email, subject: `${e.player.firstName}’s trial — ${formatDate(session.start, { weekday: 'short', day: 'numeric', month: 'short' })}`, html, sender: 'club', userId: rel(e.account) ?? undefined })
  return session
}

/** "No longer interested": withdrawn for this intake, with an optional reason. */
export async function answerNo(p: Payload, followupId: number, o: { reason?: string | null; text?: string | null }) {
  const fam = await familyRows(p, followupId)
  if (!fam) throw new TrialGroupError('This link isn’t valid any more.')
  const { audit } = await import('./v2')
  for (const r of fam.rows) {
    await p.update({ collection: 'trial-followups', id: r.id, ...q, data: { response: 'no', respondedAt: new Date().toISOString(), reason: (o.reason || null) as never, reasonText: o.text?.slice(0, 300) || null } })
    const e = r.entry as SelectionEntry
    if (isTrialist(e)) await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { status: 'withdrawn' } })
    await audit(p, { round: rel(e.round), entry: e.id, action: 'withdrawn', summary: `${e.player.firstName} ${e.player.lastName}: no longer interested${o.reason ? ` (${o.reason})` : ''}` })
  }
}

/** "Interested — no trial yet": said yes but haven't booked another trial. */
export async function interestedNoTrial(p: Payload, roundId: number) {
  const groups = await groupsForRound(p, roundId)
  if (!groups.length) return []
  const { docs } = await p.find({ collection: 'trial-followups', where: { group: { in: groups.map((g) => g.id) }, response: { equals: 'yes' }, bookedSession: { exists: false } }, limit: 1000, depth: 1, ...q, pagination: false })
  const out: { f: TrialFollowup; e: SelectionEntry }[] = []
  for (const f of docs) {
    const e = f.entry as SelectionEntry
    if (!isTrialist(e)) continue
    // Booked or invited to a trial after the email went? Then they're sorted.
    const { totalDocs } = await p.count({ collection: 'trial-invites', where: { entry: { equals: e.id }, invitedAt: { greater_than: f.sentAt ?? f.createdAt } }, ...q })
    if (!totalDocs) out.push({ f, e })
  }
  return out
}

/** Queued outcomes in a round for players who aren't in any trial group (sent from "Send outcome emails"). */
export async function notInGroups(p: Payload, roundId: number) {
  const groups = await groupsForRound(p, roundId)
  const sessions = groups.flatMap((g) => sessionIds(g))
  const inGroup = new Set<number>()
  if (sessions.length) {
    const { docs } = await p.find({ collection: 'trial-invites', where: { session: { in: sessions } }, limit: 10000, depth: 0, ...q, pagination: false, select: { entry: true } })
    for (const i of docs) inGroup.add(rel(i.entry)!)
  }
  const { docs: queued } = await p.find({ collection: 'selection-entries', where: { round: { equals: roundId }, outcomeQueued: { exists: true } }, limit: 5000, depth: 0, ...q, pagination: false, select: { outcomeQueued: true } })
  return queued.filter((e) => e.outcomeQueued && !inGroup.has(e.id)).map((e) => e.id)
}

// ── Outcomes on the decision date ────────────────────────────────────────────

/** Outcomes ready for a group: queued successful/unsuccessful, plus "another trial" not yet told. */
export async function pendingOutcomes(p: Payload, g: TrialGroup) {
  const players = await groupPlayers(p, g)
  return players.map((x) => x.e).filter((e) => e.outcomeQueued || (e.needsAnotherTrial && !e.anotherNotifiedAt && isTrialist(e)))
}

/** Release a group's outcomes: queued emails go now, and "another trial" families get their invite (or a heads-up). */
export async function releaseOutcomes(p: Payload, groupId: number, by: User | null) {
  const g = (await p.findByID({ collection: 'trial-groups', id: groupId, depth: 0, ...q })) as TrialGroup
  const pending = await pendingOutcomes(p, g)
  const queued = pending.filter((e) => e.outcomeQueued)
  const { getAgeRules } = await import('../lib/age-rules')
  const { sendQueued } = await import('./service')
  const res = queued.length ? await sendQueued(p, rel(g.round)!, by, await getAgeRules(p), queued.map((e) => e.id)) : { ok: true as const, emailed: 0, failed: [] as string[] }
  if (!res.ok) throw new TrialGroupError(res.error)
  let another = 0
  for (const e of pending.filter((x) => !x.outcomeQueued)) {
    await sendAnotherTrial(p, e, by)
    another++
  }
  await p.update({ collection: 'trial-groups', id: g.id, ...q, data: { outcomes: { ...g.outcomes, status: 'released', releasedAt: new Date().toISOString(), releasedBy: by?.id ?? null } } })
  return { emailed: (res as { emailed: number }).emailed + another, failed: (res as { failed: string[] }).failed }
}

/** "Invited to another trial": the chosen next trial, or a heads-up that a date is coming. */
async function sendAnotherTrial(p: Payload, e: SelectionEntry, by: User | null) {
  const next = rel(e.pendingInvite)
  if (next) {
    const { inviteToTrial } = await import('./v2')
    await inviteToTrial(p, { ids: [e.id], session: next, by: by ?? undefined })
  } else {
    const html = emailLayout('club', [{ heading: `${e.player.firstName}’s trial`, intro: `Hi ${esc(e.contact.firstName)} — thanks for coming along. We’d love to see ${esc(e.player.firstName)} at another trial before we make a decision. We’ll send you the date and time very soon.`, after: 'Any questions, just reply to this email.' }])
    await sendEmail(p, { to: e.contact.email, subject: `${e.player.firstName}: one more trial, please`, html, sender: 'club', userId: rel(e.account) ?? undefined })
  }
  await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { anotherNotifiedAt: new Date().toISOString(), pendingInvite: null } })
}

export async function setOutcomeHold(p: Payload, groupId: number, hold: boolean) {
  const g = (await p.findByID({ collection: 'trial-groups', id: groupId, depth: 0, ...q })) as TrialGroup
  if (g.outcomes?.status === 'released') throw new TrialGroupError('These outcomes have already been released.')
  await p.update({ collection: 'trial-groups', id: groupId, ...q, data: { outcomes: { ...g.outcomes, status: hold ? 'held' : 'waiting' } } })
}

/** "Invite to next trial" for a player in a group whose outcomes haven't gone: held for the decision date, unless the trial is sooner. */
export async function queueOrSendInvite(p: Payload, entryId: number, sessionId: number, by: User) {
  const e = await p.findByID({ collection: 'selection-entries', id: entryId, depth: 0, ...q })
  const session = await p.findByID({ collection: 'trial-sessions', id: sessionId, depth: 0, ...q })
  const { docs: invites } = await p.find({ collection: 'trial-invites', where: { entry: { equals: entryId } }, limit: 50, depth: 0, ...q, pagination: false })
  const { docs: groups } = invites.length ? await p.find({ collection: 'trial-groups', where: { and: [{ or: invites.map((i) => ({ sessions: { contains: rel(i.session)! } })) }, { 'outcomes.status': { not_equals: 'released' } }] }, limit: 5, depth: 0, ...q, pagination: false }) : { docs: [] as TrialGroup[] }
  const g = groups[0]
  if (g?.outcomes?.releaseAt && new Date(session.start) > new Date(g.outcomes.releaseAt)) {
    await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { pendingInvite: session.id, needsAnotherTrial: true } })
    return { queued: true, group: g.name, when: g.decisionYmd ? dayLabel(g.decisionYmd) : '' }
  }
  const { inviteToTrial } = await import('./v2')
  await inviteToTrial(p, { ids: [entryId], session: sessionId, by })
  await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { anotherNotifiedAt: new Date().toISOString(), pendingInvite: null } })
  return { queued: false }
}

// ── Reminders ────────────────────────────────────────────────────────────────

async function recipients(p: Payload, g: TrialGroup) {
  const ids = (g.reminderRecipients ?? []).map((u) => rel(u)!).filter(Boolean)
  const { docs } = await p.find({ collection: 'users', where: ids.length ? { id: { in: ids } } : { roles: { in: ['admin', 'committee'] } }, limit: 100, depth: 0, ...q, pagination: false })
  return docs as User[]
}

async function sendReminder(p: Payload, g: TrialGroup, k: ReminderKey, prog: { left: number; total: number }) {
  const text = reminderText(k, { group: g.name, dueLabel: dueLabel(g), decisionLabel: g.decisionYmd ? dayLabel(g.decisionYmd) : '', left: prog.left, total: prog.total, meetingLabel: g.meeting?.at ? `${formatDate(g.meeting.at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}${g.meeting.notes ? ` · ${g.meeting.notes}` : ''}` : undefined })
  const href = `/management/selections/groups/${g.id}`
  const people = await recipients(p, g)
  const html = emailLayout('club', [{ heading: text.title, intro: esc(text.body), cta: { label: 'Open selection', href: `${siteUrl()}${href}` } }])
  for (const u of people) if (u.email) await sendEmail(p, { to: u.email, subject: text.title, html, sender: 'club', userId: u.id })
  // In-portal notification (Management → Notifications) + phones
  try {
    await p.create({ collection: 'staff-feed', ...q, data: { kind: 'trial', title: text.title.slice(0, 200), detail: text.body.slice(0, 300), href, urgent: false, sourceKey: `trial-group:${g.id}:${k}`, pushStatus: 'none', textStatus: 'none' } })
  } catch {
    // already recorded
  }
  const { pushTo } = await import('../push/send')
  for (const u of people) await pushTo(p, u.id, { title: text.title, body: text.body, url: href }).catch(() => 0)
}

// ── The hourly job ───────────────────────────────────────────────────────────

/** Hourly: send due after-trial emails, follow up "still interested?", release outcomes on the decision date, remind Management. */
export async function runTrialGroups(p: Payload, now = new Date()) {
  const s = await trialSettings(p)
  const out = { postTrial: 0, reminders: 0, released: 0, interest: 0 }
  const { docs: groups } = await p.find({ collection: 'trial-groups', where: { firstTrialAt: { greater_than: new Date(now.getTime() - 120 * 86_400_000).toISOString() } }, limit: 200, depth: 0, ...q, pagination: false })
  for (const g0 of groups as TrialGroup[]) {
    try {
      const g = await checkComplete(p, g0, now)
      if (g.postTrial?.status === 'queued' && g.postTrial.sendAt && new Date(g.postTrial.sendAt) <= now) out.postTrial += (await sendPostTrial(p, g.id, now)).sent
      if (!g.attendanceCompleteAt || !g.dueYmd || !g.decisionYmd) continue
      const prog = await progressOf(p, g)
      if (prog.complete && !g.selectionCompleteAt) await p.update({ collection: 'trial-groups', id: g.id, ...q, data: { selectionCompleteAt: now.toISOString() } })
      // Decision date: release once selection is complete (only on that day — after it, Management releases)
      let released = g.outcomes?.status === 'released'
      if (!released && g.outcomes?.status !== 'held' && prog.complete && g.outcomes?.releaseAt && now >= new Date(g.outcomes.releaseAt) && localYmd(now) === g.decisionYmd) {
        await releaseOutcomes(p, g.id, null)
        released = true
        out.released++
      }
      const due = remindersDue({ attendanceCompleteAt: g.attendanceCompleteAt, meetingAt: g.meeting?.at, dueYmd: g.dueYmd, decisionYmd: g.decisionYmd, complete: prog.complete, released, sent: g.remindersSent ?? [] }, now, { time: s.reminderTime, xAfternoon: s.xAfternoonTime, off: s.remindersOff })
      if (due.length) {
        await p.update({ collection: 'trial-groups', id: g.id, ...q, data: { remindersSent: [...(g.remindersSent ?? []), ...due] } })
        for (const k of due) {
          await sendReminder(p, g, k, prog)
          out.reminders++
        }
      }
    } catch (err) {
      p.logger.error({ err, msg: `Trial group ${g0.id} job failed` })
    }
  }
  out.interest = await sweepInterest(p, now)
  return out
}

/** "Still interested?" — one reminder after 5 days, then "No response" 5 days later. */
export async function sweepInterest(p: Payload, now = new Date()) {
  const { docs } = await p.find({ collection: 'trial-followups', where: { kind: { equals: 'missed' }, response: { exists: false } }, limit: 1000, depth: 1, ...q, pagination: false })
  let n = 0
  const doneFamilies = new Set<string>()
  for (const f of docs) {
    const e = f.entry as SelectionEntry
    const g = f.group as TrialGroup
    if (!e || !g || typeof e !== 'object' || typeof g !== 'object') continue
    if (!isTrialist(e) || f.bookedSession) continue
    // Booked or invited to another trial since the email? Then there's nothing to chase.
    const since = f.resentAt ?? f.sentAt ?? f.createdAt
    if ((await p.count({ collection: 'trial-invites', where: { entry: { equals: e.id }, invitedAt: { greater_than: since } }, ...q })).totalDocs) continue
    const step = interestStep({ sentAt: f.resentAt ?? f.sentAt ?? f.createdAt, reminderAt: f.reminderAt, response: f.response, now })
    if (!step) continue
    const fam = `${g.id}|${e.contact.email.trim().toLowerCase()}`
    if (step === 'no-response') {
      await p.update({ collection: 'trial-followups', id: f.id, ...q, data: { response: 'none' } })
      n++
      continue
    }
    const claimed = await p.update({ collection: 'trial-followups', where: { id: { equals: f.id }, reminderAt: { exists: false } }, ...q, data: { reminderAt: now.toISOString() } })
    if (!claimed.docs.length || doneFamilies.has(fam)) continue
    doneFamilies.add(fam)
    const siblings = docs.filter((x) => rel(x.group) === g.id && (x.entry as SelectionEntry).contact.email.trim().toLowerCase() === e.contact.email.trim().toLowerCase())
    for (const x of siblings) if (x.id !== f.id) await p.update({ collection: 'trial-followups', id: x.id, ...q, data: { reminderAt: now.toISOString() } })
    const names = siblings.map((x) => (x.entry as SelectionEntry).player.firstName)
    const m = await renderPostTrial(p, g, { kind: 'missed', parent: e.contact.firstName, names: names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] }, { links: interestLinks(f.id), reminder: true })
    await sendEmail(p, { to: e.contact.email, subject: m.subject, html: m.html, sender: 'club', userId: rel(e.account) ?? undefined })
    n++
  }
  return n
}

// ── Dashboard ────────────────────────────────────────────────────────────────

export async function groupSummary(p: Payload, g: TrialGroup, now = new Date()) {
  const prog = await progressOf(p, g)
  const chip = g.dueYmd ? selectionChip({ dueYmd: g.dueYmd, complete: prog.complete && Boolean(g.attendanceCompleteAt), now }) : 'on-track'
  return { g, prog, chip }
}

export const ageLabelOf = (g: Pick<TrialGroup, 'sessions'>) => {
  const years = new Set<number>()
  for (const s of g.sessions ?? []) if (s && typeof s === 'object') for (const y of (s as TrialSession).birthYears ?? []) years.add(y)
  return [...years].sort((a, b) => b - a).map((y) => groupLabel(y)).join(', ')
}

export type { SelectionRound }
