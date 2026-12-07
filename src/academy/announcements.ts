import type { Payload } from 'payload'
import type { Announcement, Program, User } from '../payload-types'
import { esc, type Block } from '../lib/email-templates'
import { formatAUD, formatDate } from '../lib/format'
import { localYmd } from '../lib/time'
import { sendMarketingEmail, sendMarketingSms } from '../lib/marketing'
import { siteUrl } from '../lib/payments'
import { smsBody } from '../promotions/audience'
import { isPerTerm } from './terms/pricing'
import { ageGroupPriceLine, bookPath, groupPriceRows } from './terms/announce-text'

const q = { overrideAccess: true, depth: 0 } as const
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : (v as number | null))
const SENDER = 'Foundation Academy'
const REMINDER_DAYS = 7
const BUDGET_MS = 240_000

type Tally = { sent: number; skipped: number; failed: number }
type SendState = { ids: number[]; emailDone: number[]; smsDone: number[]; email: Tally; sms: Tally }
const zero = (): Tally => ({ sent: 0, skipped: 0, failed: 0 })

const yearOf = (p: Pick<Program, 'startDate'>) => (p.startDate ? Number(localYmd(new Date(p.startDate)).slice(0, 4)) : new Date().getFullYear())

/** "$400 for the term (2 sessions a week)" / "$25 a session (2 nights a week: $20 a session)" */
export function priceLine(p: Program) {
  const byAge = ageGroupPriceLine(p)
  if (byAge) return byAge
  if (isPerTerm(p)) return `${formatAUD(p.termPrice ?? 400)} for the term (2 sessions a week), pro-rata if you join late`
  if (p.pricePerSession != null) return `${formatAUD(p.pricePerSession)} a session${p.twoNightPricePerSession != null ? ` (2 nights a week: ${formatAUD(p.twoNightPricePerSession)} a session)` : ''}`
  return formatAUD(p.price ?? 0)
}

/** The full-year program that includes this term and is open, if any. */
async function fullYearFor(p: Payload, program: Program) {
  const { docs } = await p.find({ pagination: false, collection: 'programs', where: { type: { equals: 'academy-year' }, status: { in: ['open', 'draft'] }, yearPrograms: { in: [program.id] } }, limit: 1, ...q })
  return docs[0] ?? null
}

/** Ready-to-edit wording for a program's "registrations are open" message (or the reminder). */
export async function draftContent(p: Payload, program: Program, kind: 'open' | 'reminder') {
  const fy = await fullYearFor(p, program)
  const starts = program.startDate ? formatDate(program.startDate, { weekday: 'long', day: 'numeric', month: 'long' }) : 'soon'
  const subject = kind === 'open' ? `Registrations are open: ${program.title}` : `Reminder: ${program.title} registrations are open`
  const message = [
    kind === 'open' ? `Registrations for ${program.title} are now open.` : `${program.title} starts ${starts} and places are filling — there’s still time to register.`,
    `Training starts ${starts}. ${priceLine(program)}.`,
    program.pricingMode === 'age-groups' ? ((program.perWeek ?? '1-2') !== '1' ? 'Choose 1 or 2 sessions a week, pick your child’s days and pay online in a few minutes.' : 'Pick your child’s training day and pay online in a few minutes.') : '',
    fy ? `Or book the full year — all four terms in one payment — and save ${fy.discountPct ?? 10}%.` : '',
  ].filter(Boolean).join('\n\n')
  const smsText = `${program.title} registrations are ${kind === 'open' ? 'open' : 'still open'}: ${priceLine(program).split(',')[0]}. Register at ${siteUrl()}${bookPath(program)}`
  return { subject, message, smsText, fullYearSlug: fy?.slug ?? null }
}

/** The email as families see it (also used for the preview). */
export async function emailBlocks(p: Payload, a: Pick<Announcement, 'subject' | 'message'>, program: Program, user?: Pick<User, 'firstName'>): Promise<Block[]> {
  const fy = await fullYearFor(p, program)
  return [{
    heading: a.subject,
    intro: `${user?.firstName ? `Hi ${esc(user.firstName)} — ` : ''}${esc(a.message).replace(/\n\n/g, '<br><br>')}`,
    rows: [
      ['Program', program.title],
      ['Starts', program.startDate ? formatDate(program.startDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—'],
      ['Price', priceLine(program)],
      ...groupPriceRows(program),
      ...(program.location ? ([['Where', program.location]] as [string, string][]) : []),
      ...(fy ? ([['Full year', `${fy.title} — save ${fy.discountPct ?? 10}%`]] as [string, string][]) : []),
    ],
    cta: { label: 'Register now', href: `${siteUrl()}${bookPath(program)}` },
  }]
}

/**
 * A program has opened: create its announcement. The first one each year waits for Management's
 * approval (with a preview); after that they go straight away. Returns null if it already has one.
 */
export async function announceOpening(p: Payload, programId: number, now = new Date()) {
  const program = await p.findByID({ collection: 'programs', id: programId, ...q })
  if (program.type !== 'academy-term') return null
  const { docs: had } = await p.find({ pagination: false, collection: 'announcements', where: { program: { equals: programId }, kind: { equals: 'open' } }, sort: '-createdAt', limit: 1, ...q })
  // Written ahead on Term setup to go when bookings open: due now
  if (had[0]?.status === 'scheduled' && !had[0].scheduledFor) return p.update({ collection: 'announcements', id: had[0].id, data: { scheduledFor: now.toISOString() }, ...q })
  if (had.length) return null
  const year = yearOf(program)
  const approvedThisYear = (await p.count({ collection: 'announcements', where: { year: { equals: year }, kind: { equals: 'open' }, status: { in: ['scheduled', 'sending', 'sent'] } }, overrideAccess: true })).totalDocs > 0
  const c = await draftContent(p, program, 'open')
  return p.create({ collection: 'announcements', data: { program: programId, kind: 'open', year, status: approvedThisYear ? 'scheduled' : 'needs-approval', subject: c.subject, message: c.message, smsText: c.smsText, scheduledFor: now.toISOString() }, ...q })
}

/** Families who've registered (or are paying) for this program — the reminder skips them. */
async function registeredAccounts(p: Payload, programId: number) {
  const { docs } = await p.find({ pagination: false, collection: 'academy-registrations', where: { program: { equals: programId }, status: { in: ['offered', 'pending_payment', 'paid'] } }, limit: 20000, ...q, select: { account: true, contact: true } })
  return { ids: new Set(docs.map((r) => idOf(r.account)).filter(Boolean) as number[]), emails: new Set(docs.map((r) => r.contact?.email?.toLowerCase()).filter(Boolean) as string[]) }
}

/** Every family opted in to marketing (consent is checked again for each one as it sends). */
export async function announcementAudience(p: Payload, a: Pick<Announcement, 'kind' | 'program'>) {
  const { docs } = await p.find({ pagination: false, collection: 'users', where: { roles: { contains: 'parent' }, or: [{ marketingEmail: { equals: true } }, { marketingSms: { equals: true } }] }, limit: 20000, ...q, select: { email: true, marketingEmail: true, marketingSms: true, smsOptOut: true, phone: true } })
  let users = docs
  if (a.kind === 'reminder') {
    const reg = await registeredAccounts(p, idOf(a.program)!)
    users = users.filter((u) => !reg.ids.has(u.id) && !reg.emails.has(u.email.toLowerCase()))
  }
  return {
    ids: users.map((u) => u.id),
    email: users.filter((u) => u.marketingEmail === true).length,
    sms: users.filter((u) => u.marketingSms === true && u.smsOptOut !== true && !!u.phone).length,
  }
}

/** Approve (and send now). */
export async function approveAnnouncement(p: Payload, id: number, by: number, edits?: { subject?: string; message?: string; smsText?: string }) {
  const a = await p.findByID({ collection: 'announcements', id, ...q })
  if (a.status !== 'needs-approval') throw new Error('This announcement has already been dealt with.')
  // Approved before bookings open: it goes when they open
  const waiting = a.kind === 'open' && !(await isOpen(p, idOf(a.program)!))
  await p.update({ collection: 'announcements', id, data: { ...edits, status: 'scheduled', approvedBy: by, scheduledFor: waiting ? null : new Date().toISOString() }, ...q })
  return waiting ? null : sendAnnouncement(p, id)
}

async function isOpen(p: Payload, programId: number) {
  const program = await p.findByID({ collection: 'programs', id: programId, ...q, disableErrors: true })
  return program?.status === 'open' || program?.status === 'full'
}

/** Start sending: claim it, fix the audience, then send (carries on later if it runs out of time). */
export async function sendAnnouncement(p: Payload, id: number) {
  // "Registrations are open" never goes before the term is open (it waits for the opening)
  const pending = await p.findByID({ collection: 'announcements', id, ...q })
  if (pending.kind === 'open' && pending.status === 'scheduled' && !(await isOpen(p, idOf(pending.program)!))) {
    await p.update({ collection: 'announcements', id, data: { scheduledFor: null }, ...q })
    return null
  }
  const claimed = await p.update({ collection: 'announcements', where: { id: { equals: id }, status: { equals: 'scheduled' } }, data: { status: 'sending', sentAt: new Date().toISOString() }, ...q })
  if (!claimed.docs.length) return null
  const a = claimed.docs[0]
  const { ids } = await announcementAudience(p, a)
  await p.update({ collection: 'announcements', id, data: { sendState: { ids, emailDone: [], smsDone: [], email: zero(), sms: zero() } satisfies SendState }, ...q })
  // Phone notification ("New holiday camps and 1-on-1 times") to the same opted-in families, once
  if (a.kind === 'open') {
    const program = await p.findByID({ collection: 'programs', id: idOf(a.program)!, ...q }).catch(() => null)
    await (await import('../lib/app-install')).notifyMany(p, ids, 'openings', { title: 'Registrations are open', body: program ? `${program.title} — book your place now.` : a.subject, url: program?.slug ? `/programs/${program.slug}` : '/academy', tag: `announcement-${a.id}` }).catch(() => 0)
  }
  return continueAnnouncement(p, id)
}

export async function continueAnnouncement(p: Payload, id: number, budgetMs = BUDGET_MS) {
  const deadline = Date.now() + budgetMs
  const a = await p.findByID({ collection: 'announcements', id, ...q })
  const program = await p.findByID({ collection: 'programs', id: idOf(a.program)!, ...q })
  const state = { email: zero(), sms: zero(), emailDone: [], smsDone: [], ids: [], ...((a.sendState ?? {}) as Partial<SendState>) } as SendState
  const add = (t: Tally, r: Tally) => ({ sent: t.sent + r.sent, skipped: t.skipped + r.skipped, failed: t.failed + r.failed })
  const blocks = await emailBlocks(p, a, program)
  let finished = true
  const leftEmail = state.ids.filter((x) => !state.emailDone.includes(x))
  if (leftEmail.length) {
    const r = await sendMarketingEmail(p, { userIds: leftEmail, subject: a.subject, brand: 'academy', blocks: (u) => blocks.map((b, i) => (i === 0 ? { ...b, intro: `${u.firstName ? `Hi ${esc(u.firstName)} — ` : ''}${esc(a.message).replace(/\n\n/g, '<br><br>')}` } : b)), deadline })
    state.emailDone.push(...r.done)
    state.email = add(state.email, r)
    finished &&= r.finished
  }
  if (finished && a.smsText) {
    const leftSms = state.ids.filter((x) => !state.smsDone.includes(x))
    if (leftSms.length) {
      const r = await sendMarketingSms(p, { userIds: leftSms, body: smsBody(a.smsText, SENDER), deadline })
      state.smsDone.push(...r.done)
      state.sms = add(state.sms, r)
      finished &&= r.finished
    }
  }
  const counts = { audience: state.ids.length, email: state.email, sms: state.sms, finished }
  const done = finished ? { status: 'sent' as const, sendCompletedAt: new Date().toISOString() } : {}
  await p.update({ collection: 'announcements', id, data: { sendState: state, sentCounts: counts, ...done }, ...q })
  // A week later: remind the opted-in families who still haven't registered
  if (finished && a.kind === 'open') {
    const c = await draftContent(p, program, 'reminder')
    await p.create({ collection: 'announcements', data: { program: program.id, kind: 'reminder', year: a.year, status: 'scheduled', subject: c.subject, message: c.message, smsText: c.smsText, scheduledFor: new Date(Date.now() + REMINDER_DAYS * 86_400_000).toISOString() }, ...q })
  }
  return counts
}

/** Scheduled job + page views: send what's due, carry on unfinished sends. */
export async function runAnnouncements(p: Payload, now = new Date()) {
  const { docs: due } = await p.find({ pagination: false, collection: 'announcements', where: { status: { equals: 'scheduled' }, scheduledFor: { less_than_equal: now.toISOString() } }, limit: 10, ...q })
  for (const a of due) await sendAnnouncement(p, a.id).catch((e) => p.logger.error({ err: e, msg: `Announcement ${a.id} failed` }))
  const { docs: going } = await p.find({ pagination: false, collection: 'announcements', where: { status: { equals: 'sending' } }, limit: 10, ...q })
  for (const a of going) await continueAnnouncement(p, a.id, 120_000).catch((e) => p.logger.error({ err: e, msg: `Announcement ${a.id} could not continue` }))
  return { sent: due.length, continued: going.length }
}

// ── Term setup: the announcement written ahead of the opening ─────────────────────────────────

export type AnnounceWhen = 'auto' | 'approve' | 'none'

/** The term's "registrations are open" announcement (the latest), if there is one. */
export async function termAnnouncement(p: Payload, programId: number) {
  const { docs } = await p.find({ pagination: false, collection: 'announcements', where: { program: { equals: programId }, kind: { equals: 'open' } }, sort: '-createdAt', limit: 1, ...q })
  return docs[0] ?? null
}

/** Whether the year's first announcement has been approved yet (after that they can go automatically). */
export async function approvedThisYear(p: Payload, program: Program) {
  return (await p.count({ collection: 'announcements', where: { year: { equals: yearOf(program) }, kind: { equals: 'open' }, status: { in: ['scheduled', 'sending', 'sent'] } }, overrideAccess: true })).totalDocs > 0
}

/**
 * Save the announcement from Term setup: send automatically when bookings open (or straight away if they're
 * open), hold it for approval on the Announcements page, or don't send one for this term.
 */
export async function saveTermAnnouncement(p: Payload, programId: number, d: { subject: string; message: string; smsText: string; when: AnnounceWhen }, by: number) {
  const program = await p.findByID({ collection: 'programs', id: programId, ...q })
  if (d.when !== 'none' && (!d.subject.trim() || !d.message.trim())) throw new AnnounceError('The subject and email message can’t be empty.')
  const had = await termAnnouncement(p, programId)
  if (had && (had.status === 'sending' || had.status === 'sent')) throw new AnnounceError('This term’s announcement has already been sent.')
  const open = program.status === 'open' || program.status === 'full'
  const status = d.when === 'none' ? ('cancelled' as const) : d.when === 'auto' ? ('scheduled' as const) : ('needs-approval' as const)
  const data = {
    subject: d.subject.trim().slice(0, 200) || (had?.subject ?? program.title),
    message: d.message.trim().slice(0, 4000) || (had?.message ?? program.title),
    smsText: d.smsText.trim().slice(0, 300),
    status,
    approvedBy: d.when === 'auto' ? by : null,
    scheduledFor: d.when === 'auto' && open ? new Date().toISOString() : null,
  }
  return had
    ? p.update({ collection: 'announcements', id: had.id, data, ...q })
    : p.create({ collection: 'announcements', data: { ...data, program: programId, kind: 'open', year: yearOf(program) }, ...q })
}

export class AnnounceError extends Error {}
