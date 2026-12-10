import { randomBytes } from 'crypto'
import type { Payload } from 'payload'
import type { Participant, RfaTournament, TournamentInvite, TournamentSquad, User } from '@/payload-types'
import { sendEmail } from '../lib/email'
import { sendSms, toE164 } from '../lib/sms'
import { timeWord } from '../lib/follow-up-rules'
import { emailLayout } from '../lib/email-templates'
import { siteUrl } from '../lib/payments'
import { formatDate } from '../lib/format'
import { birthYearOf } from '../lib/age-groups'

const q = { overrideAccess: true, depth: 0 } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export class TournamentError extends Error {}

/** Places taken in a squad: accepted (fee to pay) and confirmed — plus invites still waiting for an answer. */
export function squadCounts(invites: Pick<TournamentInvite, 'status'>[]) {
  const n = (s: string) => invites.filter((i) => i.status === s).length
  return { invited: invites.length, accepted: n('accepted') + n('paid'), paid: n('paid'), declined: n('declined'), noResponse: n('invited'), expired: n('expired') }
}
/** How many more players can be invited without going over the squad size (outstanding invites count). */
export const openPlaces = (limit: number, invites: Pick<TournamentInvite, 'status'>[]) => Math.max(0, limit - invites.filter((i) => ['invited', 'accepted', 'paid'].includes(i.status)).length)

export const inviteUrl = (inv: Pick<TournamentInvite, 'token'>) => `${siteUrl()}/tournaments/invite/${inv.token}`
const dateRange = (t: RfaTournament) => (t.endDate && t.endDate.slice(0, 10) !== t.startDate.slice(0, 10) ? `${formatDate(t.startDate, { weekday: 'short', day: 'numeric', month: 'short' })} – ${formatDate(t.endDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}` : formatDate(t.startDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))
export const squadLimit = (t: Pick<RfaTournament, 'squadSize'>, s: Pick<TournamentSquad, 'limit'>) => s.limit || t.squadSize || 10

type Priced = Pick<TournamentInvite, 'price' | 'priceNote'>
/** What this player pays: their special price (e.g. only some days), else the tournament fee. */
export const inviteFee = (t: Pick<RfaTournament, 'fee'>, inv?: Partial<Priced> | null) => (inv?.price ?? t.fee ?? 0) || 0
/** "$60.00 (Saturday games only)", "$120.00" or "No fee". */
export function feeText(t: Pick<RfaTournament, 'fee'>, inv?: Partial<Priced> | null) {
  const fee = inviteFee(t, inv)
  const note = inv?.price != null && inv.priceNote ? ` (${inv.priceNote})` : ''
  return fee ? `$${fee.toFixed(2)}${note}` : `No fee${note}`
}

/** The invoice line for a place (the special price's note goes in the description). Source format is fixed: invoicePaid() reads it. */
const inviteLine = (t: RfaTournament, s: TournamentSquad, inv: Pick<TournamentInvite, 'id'> & Partial<Priced>) => ({ description: `${t.name} — ${s.name}${inv.price != null && inv.priceNote ? ` (${inv.priceNote})` : ''}`, quantity: 1, unitPrice: inviteFee(t, inv), source: `tournament-invite:${inv.id}` })

function detailRows(t: RfaTournament, s: TournamentSquad, inv?: Priced): [string, string][] {
  return [
    ['Tournament', t.name],
    ['Squad', s.name],
    ['When', dateRange(t)],
    ...(t.arrivalTime ? ([['Arrive', t.arrivalTime]] as [string, string][]) : []),
    ...(t.venue ? ([['Where', t.venue]] as [string, string][]) : []),
    ['Fee', feeText(t, inv)],
    ['Reply by', formatDate(t.rsvpDeadline, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })],
  ]
}

/** Plain characters only, so the text stays in standard SMS encoding (curly quotes or dashes would make it cost ~3x as many parts). */
const plain = (x: string) => x.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[\u00A0\u202F]/g, ' ')

/** The text message that goes with the invite email (and with the one reminder). */
export function inviteSms(o: { kind: 'invite' | 'reminder'; first: string; squad: string; tournament: string; when: string; replyBy: string; url: string }) {
  return plain(
    o.kind === 'reminder'
      ? `Foundation Academy reminder: we haven't had a reply about ${o.first} playing in ${o.squad} at ${o.tournament} (${o.when}). Please accept or decline by ${o.replyBy}: ${o.url}`
      : `Foundation Academy: ${o.first} is invited to play for us in ${o.squad} at ${o.tournament} (${o.when}). Please accept or decline by ${o.replyBy}: ${o.url}`,
  )
}
const smsWhen = (t: RfaTournament) => {
  const d = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' })
  return t.endDate && t.endDate.slice(0, 10) !== t.startDate.slice(0, 10) ? `${d(t.startDate)} - ${d(t.endDate)}` : d(t.startDate)
}

async function familyRecipients(p: Payload, accountId: number) {
  const parent = (await p.findByID({ collection: 'users', id: accountId, ...q })) as User
  const { docs: others } = await p.find({ ...q, collection: 'users', where: { familyAccount: { equals: accountId } }, limit: 5, pagination: false })
  return [parent, ...others]
}

/** Email (with Accept / Decline) + push to the family. */
export async function sendInvite(p: Payload, inv: TournamentInvite, t: RfaTournament, s: TournamentSquad, kind: 'invite' | 'reminder') {
  const accountId = rel(inv.account)
  if (!accountId) return
  const url = inviteUrl(inv)
  const people = await familyRecipients(p, accountId)
  const first = (inv.playerName ?? '').split(' ')[0] || 'Your player'
  const heading = kind === 'reminder' ? `Reminder: please reply for ${first}` : `${first} is invited to ${t.name}`
  const intro = `${kind === 'reminder' ? 'We haven’t had a reply yet. ' : ''}We’d love ${esc(first)} to play for the Rowville Foundation Academy in <strong>${esc(s.name)}</strong> at ${esc(t.name)}. Please let us know by ${esc(formatDate(t.rsvpDeadline, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }))}.`
  const after = [
    `<p style="margin:0 0 12px"><a href="${url}?a=accept" style="display:inline-block;background:#000;color:#fff;font:bold 15px Arial,sans-serif;text-decoration:none;padding:12px 24px;margin-right:8px">Accept</a> <a href="${url}?a=decline" style="display:inline-block;border:2px solid #000;color:#000;font:bold 15px Arial,sans-serif;text-decoration:none;padding:10px 22px">Decline</a></p>`,
    t.whatToBring ? `<strong>What to bring</strong><br>${esc(t.whatToBring).replace(/\n/g, '<br>')}` : '',
    t.details ? esc(t.details).replace(/\n/g, '<br>') : '',
    inviteFee(t, inv) ? `Accepting takes you to payment — ${esc(first)}’s place is confirmed once the fee is paid.` : '',
  ].filter(Boolean).join('<br><br>')
  for (const u of people) {
    await sendEmail(p, { to: u.email, subject: kind === 'reminder' ? `Reminder: ${t.name} — please reply for ${first}` : `${first} is invited to ${t.name}`, html: emailLayout('academy', [{ heading, intro, rows: detailRows(t, s, inv), after }]), sender: 'academy', userId: u.id }).catch((e) => p.logger.error({ err: e, msg: `Tournament invite email ${inv.id} failed` }))
  }
  // A text too, so the invite isn't missed (one per mobile number; anyone who replied STOP is skipped)
  const body = inviteSms({ kind, first, squad: s.name, tournament: t.name, when: smsWhen(t), replyBy: `${formatDate(t.rsvpDeadline, { weekday: 'short', day: 'numeric', month: 'short' })} ${timeWord(new Date(t.rsvpDeadline))}`, url })
  const texted = new Set<string>()
  for (const u of people) {
    const to = toE164(u.phone)
    if (!to || texted.has(to)) continue
    texted.add(to)
    await sendSms(p, { to, body, kind: kind === 'reminder' ? 'reminder' : 'service', optedOut: u.smsOptOut, userId: u.id }).catch((e) => p.logger.error({ err: e, msg: `Tournament invite text ${inv.id} failed` }))
  }
  const { notifyMany } = await import('../lib/app-install')
  await notifyMany(p, people.map((u) => u.id), 'teams', { title: kind === 'reminder' ? `Reply for ${first}: ${t.name}` : `${first} is invited to ${t.name}`, body: `${s.name} · ${dateRange(t)}. Tap to accept or decline.`, url: `/tournaments/invite/${inv.token}`, tag: `tournament-invite-${inv.id}` })
}

/** Invite players to a squad (only up to the squad size, counting outstanding invites). */
export async function invitePlayers(p: Payload, squadId: number, participantIds: number[], by: User, price?: { price: number; priceNote?: string | null }) {
  const s = (await p.findByID({ collection: 'tournament-squads', id: squadId, ...q })) as TournamentSquad
  const t = (await p.findByID({ collection: 'rfa-tournaments', id: rel(s.tournament)!, ...q })) as RfaTournament
  if (new Date(t.rsvpDeadline) < new Date()) throw new TournamentError('The RSVP deadline has passed — move it later to invite more players.')
  const { docs: existing } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: squadId } }, limit: 500, pagination: false })
  const already = new Set(existing.map((i) => rel(i.participant)))
  const fresh = [...new Set(participantIds)].filter((id) => !already.has(id))
  const room = openPlaces(squadLimit(t, s), existing)
  if (fresh.length > room) throw new TournamentError(`Only ${room} place${room === 1 ? '' : 's'} left in ${s.name} (team size ${squadLimit(t, s)}, counting invites waiting for a reply). Choose fewer players.`)
  const created: TournamentInvite[] = []
  for (const id of fresh) {
    const kid = (await p.findByID({ collection: 'participants', id, ...q })) as Participant
    const inv = await p.create({ ...q, collection: 'tournament-invites', data: { tournament: t.id, squad: s.id, participant: kid.id, account: rel(kid.account), playerName: `${kid.firstName} ${kid.lastName}`, birthYear: birthYearOf(kid.dateOfBirth), status: 'invited', token: randomBytes(18).toString('base64url'), invitedAt: new Date().toISOString(), invitedBy: by.id, ...(price ? { price: price.price, priceNote: price.priceNote || null } : {}) } })
    await sendInvite(p, inv, t, s, 'invite')
    created.push(inv)
  }
  return { invited: created.length, skipped: participantIds.length - created.length }
}

/**
 * Re-invite players whose invite expired (e.g. after the RSVP deadline was moved later): a fresh link, a fresh
 * reminder, and the invite email + text again. Only while the deadline is still ahead and the squad has room.
 */
export async function reinvitePlayers(p: Payload, squadId: number, inviteIds: number[], by: User, now = new Date()) {
  const s = (await p.findByID({ collection: 'tournament-squads', id: squadId, ...q })) as TournamentSquad
  const t = (await p.findByID({ collection: 'rfa-tournaments', id: rel(s.tournament)!, ...q })) as RfaTournament
  if (new Date(t.rsvpDeadline) <= now) throw new TournamentError('The RSVP deadline has passed — move it later first, then re-invite.')
  const { docs: existing } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: squadId } }, limit: 500, pagination: false })
  const wanted = new Set(inviteIds)
  const expired = existing.filter((i) => i.status === 'expired' && wanted.has(i.id))
  if (!expired.length) throw new TournamentError('No expired invites to send again.')
  const room = openPlaces(squadLimit(t, s), existing)
  if (expired.length > room) throw new TournamentError(`Only ${room} place${room === 1 ? '' : 's'} left in ${s.name} (team size ${squadLimit(t, s)}, counting invites waiting for a reply). Re-invite fewer players.`)
  let sent = 0
  for (const old of expired) {
    const inv = (await p.update({ ...q, collection: 'tournament-invites', id: old.id, data: { status: 'invited', token: randomBytes(18).toString('base64url'), invitedAt: now.toISOString(), invitedBy: by.id, reminderAt: null, respondedAt: null } })) as TournamentInvite
    await sendInvite(p, inv, t, s, 'invite')
    sent++
  }
  return { reinvited: sent }
}

/**
 * Give a player a special price (e.g. they can only come some days), or put them back on the tournament fee (price null).
 * Before they reply it changes what they'll pay; after they've accepted, their unpaid invoice is changed to match
 * (a price of $0 confirms the place and cancels the invoice). Paid places can't be changed here.
 * With `tell`, the family is emailed: the invite again (waiting for a reply) or the new amount with a pay button (accepted).
 */
export async function setInvitePrice(p: Payload, o: { invite: number; squad: number; price: number | null; priceNote?: string | null; tell: boolean }, now = new Date()) {
  const inv = (await p.findByID({ ...q, collection: 'tournament-invites', id: o.invite, disableErrors: true })) as TournamentInvite | null
  if (!inv || rel(inv.squad) !== o.squad) throw new TournamentError('That player isn’t in this team any more.')
  if (o.price != null && (!Number.isFinite(o.price) || o.price < 0 || o.price > 10000)) throw new TournamentError('Enter a price in dollars, e.g. 60.')
  if (inv.status === 'paid') throw new TournamentError(`${inv.playerName} has already paid, so their price can’t be changed here.`)
  if (!['invited', 'accepted', 'expired'].includes(inv.status)) throw new TournamentError(`${inv.playerName}’s invite was ${inv.status}, so there’s no price to change.`)
  const s = (await p.findByID({ ...q, collection: 'tournament-squads', id: o.squad })) as TournamentSquad
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(s.tournament)! })) as RfaTournament
  const price = o.price == null ? null : Math.round(o.price * 100) / 100
  const priced = { price, priceNote: price == null ? null : o.priceNote?.trim().slice(0, 120) || null }
  const fee = inviteFee(t, priced)
  const first = (inv.playerName ?? '').split(' ')[0] || 'Your player'
  let updated = (await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: priced })) as TournamentInvite
  let payLink: string | null = null
  if (inv.status === 'accepted' && inv.invoice) {
    const { saveInvoice, cancelInvoice, invoiceLink } = await import('../invoices/service')
    const invoice = await p.findByID({ ...q, collection: 'invoices', id: rel(inv.invoice)!, showHiddenFields: true })
    if (invoice.status === 'paid') throw new TournamentError(`${inv.playerName} has already paid, so their price can’t be changed here.`)
    if (fee > 0) {
      const saved = await saveInvoice(p, { payee: invoice.payee, account: rel(invoice.account), contactName: invoice.contactName, contactEmail: invoice.contactEmail, contactPhone: invoice.contactPhone, playerName: invoice.playerName, items: [inviteLine(t, s, updated)], dueDate: invoice.dueDate, note: invoice.note }, { id: invoice.id })
      payLink = invoiceLink({ reference: saved.reference, token: invoice.token })
    } else {
      if (invoice.status === 'sent' || invoice.status === 'draft') await cancelInvoice(p, invoice.id)
      updated = (await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: 'paid', paidAt: now.toISOString(), invoice: null } })) as TournamentInvite
    }
  }
  if (o.tell) {
    if (updated.status === 'invited') await sendInvite(p, updated, t, s, 'invite')
    else if (inv.status === 'accepted') {
      const paid = updated.status === 'paid'
      const heading = paid ? `${first}’s place is confirmed` : `Updated fee for ${first}`
      const intro = paid
        ? `There’s now no fee for ${esc(first)}’s place in <strong>${esc(s.name)}</strong> at ${esc(t.name)}${priced.priceNote ? ` (${esc(priced.priceNote)})` : ''}, so the place is confirmed. There’s nothing to pay.`
        : `We’ve changed the fee for ${esc(first)}’s place in <strong>${esc(s.name)}</strong> at ${esc(t.name)} to <strong>$${fee.toFixed(2)}</strong>${priced.priceNote ? ` (${esc(priced.priceNote)})` : ''}. The place is confirmed once it’s paid.`
      for (const u of await familyRecipients(p, rel(inv.account)!)) {
        await sendEmail(p, { to: u.email, subject: `${heading} — ${t.name}`, html: emailLayout('academy', [{ heading, intro, rows: detailRows(t, s, updated), ...(payLink ? { cta: { label: `Pay $${fee.toFixed(2)}`, href: payLink } } : {}) }]), sender: 'academy', userId: u.id }).catch((e) => p.logger.error({ err: e, msg: `Tournament price email ${inv.id} failed` }))
      }
    }
  }
  return { status: updated.status, fee }
}

export async function inviteByToken(p: Payload, token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null
  const inv = (await p.find({ ...q, depth: 1, collection: 'tournament-invites', where: { token: { equals: token } }, limit: 1, pagination: false })).docs[0]
  if (!inv) return null
  return { inv, t: inv.tournament as RfaTournament, s: inv.squad as TournamentSquad }
}

/** Accept or decline. With a fee, accepting creates an invoice and returns its payment link. */
export async function respond(p: Payload, token: string, answer: 'accept' | 'decline', now = new Date()): Promise<{ status: TournamentInvite['status']; payUrl?: string }> {
  const found = await inviteByToken(p, token)
  if (!found) throw new TournamentError('This invite link isn’t valid.')
  const { inv, t, s } = found
  if (inv.status === 'accepted' && answer === 'accept' && inv.invoice) {
    const invoice = await p.findByID({ collection: 'invoices', id: rel(inv.invoice)!, ...q, showHiddenFields: true })
    return { status: 'accepted', payUrl: `/invoice/${invoice.reference}/${invoice.token}` }
  }
  if (inv.status !== 'invited') {
    const msg: Record<string, string> = { accepted: 'You’ve already accepted — thank you.', paid: 'You’re all confirmed — see you there!', declined: 'You’ve already declined this invite.', expired: 'The reply deadline has passed — contact the Academy if you’d still like to play.', withdrawn: 'This invite has been withdrawn.' }
    throw new TournamentError(msg[inv.status] ?? 'This invite has already been answered.')
  }
  if (new Date(t.rsvpDeadline) < now) {
    await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: 'expired' } })
    throw new TournamentError('The reply deadline has passed — contact the Academy if you’d still like to play.')
  }
  if (answer === 'decline') {
    await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: 'declined', respondedAt: now.toISOString() } })
    return { status: 'declined' }
  }
  // The squad size is never exceeded by acceptances
  const { docs: all } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: s.id }, status: { in: ['accepted', 'paid'] } }, limit: 500, pagination: false })
  if (all.length >= squadLimit(t, s)) throw new TournamentError(`Sorry — ${s.name} is now full. The Academy will be in touch if a place comes up.`)
  const fee = inviteFee(t, inv)
  if (!fee) {
    await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: 'paid', respondedAt: now.toISOString(), paidAt: now.toISOString() } })
    return { status: 'paid' }
  }
  const { saveInvoice } = await import('../invoices/service')
  const invoice = await saveInvoice(p, { payee: 'academy', account: rel(inv.account), contactName: '', playerName: inv.playerName, items: [inviteLine(t, s, inv)], dueDate: t.rsvpDeadline, note: `${inv.playerName}’s place in ${s.name} is confirmed once this is paid.` })
  // Ready to pay straight away (the family is taken to it now — no separate invoice email)
  await p.update({ ...q, collection: 'invoices', id: invoice.id, data: { status: 'sent', sentAt: now.toISOString() } })
  await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: 'accepted', respondedAt: now.toISOString(), invoice: invoice.id } })
  const fresh = await p.findByID({ collection: 'invoices', id: invoice.id, ...q, showHiddenFields: true })
  return { status: 'accepted', payUrl: `/invoice/${fresh.reference}/${fresh.token}` }
}

/** Called when an invoice is paid: confirms the tournament place it was for. */
export async function invoicePaid(p: Payload, invoice: { id: number; items?: { source?: string | null }[] | null }) {
  for (const it of invoice.items ?? []) {
    const m = it.source?.match(/^tournament-invite:(\d+)$/)
    if (!m) continue
    const inv = await p.findByID({ collection: 'tournament-invites', id: Number(m[1]), ...q, disableErrors: true })
    if (inv && inv.status !== 'paid') await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: 'paid', paidAt: new Date().toISOString() } })
  }
}

/** Hourly: one reminder 48 hours before the deadline (no reply yet), then expire unanswered invites. Idempotent. */
export async function sweepInvites(p: Payload, now = new Date()) {
  const nowIso = now.toISOString()
  const { docs: open } = await p.find({ ...q, depth: 1, collection: 'tournament-invites', where: { status: { equals: 'invited' } }, limit: 2000, pagination: false })
  let reminded = 0
  let expired = 0
  for (const inv of open) {
    const t = inv.tournament as RfaTournament
    const s = inv.squad as TournamentSquad
    if (!t || typeof t !== 'object') continue
    const deadline = new Date(t.rsvpDeadline).getTime()
    if (deadline <= now.getTime()) {
      await p.update({ ...q, collection: 'tournament-invites', where: { id: { equals: inv.id }, status: { equals: 'invited' } }, data: { status: 'expired' } })
      expired++
    } else if (!inv.reminderAt && deadline - now.getTime() <= 48 * 3_600_000) {
      const claimed = await p.update({ ...q, collection: 'tournament-invites', where: { id: { equals: inv.id }, reminderAt: { exists: false } }, data: { reminderAt: nowIso } })
      if (!claimed.docs.length) continue
      await sendInvite(p, { ...inv, tournament: t.id, squad: s.id } as TournamentInvite, t, s, 'reminder')
      reminded++
    }
  }
  return { reminded, expired }
}

/** A family's tournament invites (to answer) and confirmed places, for their account page. */
export async function familyTournaments(p: Payload, accountId: number) {
  const { docs } = await p.find({ ...q, depth: 1, collection: 'tournament-invites', where: { account: { equals: accountId }, status: { in: ['invited', 'accepted', 'paid'] } }, sort: '-invitedAt', limit: 50, pagination: false })
  const today = new Date(Date.now() - 86_400_000).toISOString()
  return docs.filter((i) => typeof i.tournament === 'object' && ((i.tournament as RfaTournament).endDate ?? (i.tournament as RfaTournament).startDate) >= today).map((i) => ({ inv: i, t: i.tournament as RfaTournament, s: i.squad as TournamentSquad, url: `/tournaments/invite/${i.token}`, when: dateRange(i.tournament as RfaTournament) }))
}

export type InvitablePlayer = { key: string; participantId: number | null; firstName: string; lastName: string; dateOfBirth: string | null; rfa: boolean; eagles: boolean; trial: boolean; sameAs: number[] }

/**
 * Players Management can invite to a tournament: anyone in the portal (not marked inactive) plus this season's
 * Eagles trial players who don't have a player record yet — or just RFA / Eagles / trial players.
 * Trial players are keyed "e:<entry id>" and get a player record (and family account) when invited.
 * One row per child: records that look like the same child (see players/duplicates) are combined, inviting the
 * record already invited to this tournament, else the one most in use; `sameAs` lists the child's other records.
 */
export async function tournamentPlayers(p: Payload, o: { birthYears?: number[]; q?: string; who?: 'all' | 'rfa' | 'eagles' | 'trials'; tournament?: number } = {}): Promise<InvitablePlayer[]> {
  const { getAgeRules } = await import('../lib/age-rules')
  const { duplicateGroups, pickPrimary, sameChild, dobDay, normName } = await import('../players/duplicates')
  const { season } = await getAgeRules(p)
  const [{ docs: regs }, { docs: entries }, { docs: invitedHere }] = await Promise.all([
    p.find({ ...q, collection: 'academy-registrations', where: { status: { equals: 'paid' } }, limit: 5000, pagination: false, select: { participant: true } }),
    p.find({ ...q, collection: 'selection-entries', where: { kind: { equals: 'rowville' }, season: { equals: season } }, limit: 5000, pagination: false, select: { participant: true, player: true } }),
    o.tournament ? p.find({ ...q, collection: 'tournament-invites', where: { tournament: { equals: o.tournament }, status: { in: ['invited', 'accepted', 'paid'] } }, limit: 5000, pagination: false, select: { participant: true } }) : Promise.resolve({ docs: [] as { participant?: unknown }[] }),
  ])
  const paidTerm = new Set(regs.map((r) => rel(r.participant)).filter((x): x is number => Boolean(x)))
  const trialKids = new Set(entries.map((e) => rel(e.participant)).filter((x): x is number => Boolean(x)))
  const here = new Set(invitedHere.map((i) => rel(i.participant)))
  const who = o.who ?? 'all'
  const { docs } = await p.find({ ...q, collection: 'participants', where: { status: { not_equals: 'inactive' } }, sort: 'firstName', limit: 10000, pagination: false, select: { firstName: true, lastName: true, dateOfBirth: true, memberships: true, status: true, updatedAt: true, distinctFrom: true } })
  const flags = (k: (typeof docs)[number]) => ({ rfa: (k.memberships ?? []).includes('rfa') || paidTerm.has(k.id), eagles: (k.memberships ?? []).includes('rowville'), trial: trialKids.has(k.id) })
  // One row per child
  const groups = duplicateGroups(docs)
  const grouped = new Set(groups.flat().map((k) => k.id))
  const rows = [...groups, ...docs.filter((k) => !grouped.has(k.id)).map((k) => [k])].map((g) => {
    const main = pickPrimary(g, (k) => (here.has(k.id) ? 100 : 0) + (paidTerm.has(k.id) ? 10 : 0) + (k.memberships ?? []).length)
    const f = g.map(flags)
    return { key: `p:${main.id}`, participantId: main.id, firstName: main.firstName, lastName: main.lastName, dateOfBirth: main.dateOfBirth ?? null, rfa: f.some((x) => x.rfa), eagles: f.some((x) => x.eagles), trial: f.some((x) => x.trial), sameAs: g.filter((k) => k.id !== main.id).map((k) => k.id) }
  })
  const out: InvitablePlayer[] = rows.filter((k) => (who === 'rfa' ? k.rfa : who === 'eagles' ? k.eagles : who === 'trials' ? k.trial : true))
  // Trial players with no player record yet (unless they're already listed, or listed twice in the trials)
  if (who === 'all' || who === 'trials') {
    const byDay = new Map<string, { id: number; firstName: string; lastName: string; dateOfBirth?: string | null }[]>()
    const add = (r: { id: number; firstName: string; lastName: string; dateOfBirth?: string | null }) => byDay.set(dobDay(r.dateOfBirth), [...(byDay.get(dobDay(r.dateOfBirth)) ?? []), r])
    const near = (d?: string | null) => { const t = Date.parse(dobDay(d)); return [-1, 0, 1].flatMap((n) => byDay.get(new Date(t + n * 86_400_000).toISOString().slice(0, 10)) ?? []) }
    for (const k of docs) add(k)
    const noDob = new Set<string>()
    for (const e of entries) {
      if (rel(e.participant) || !e.player?.firstName) continue
      if (e.player.dateOfBirth) {
        const rec = { id: -e.id, firstName: e.player.firstName, lastName: e.player.lastName ?? '', dateOfBirth: e.player.dateOfBirth }
        if (near(rec.dateOfBirth).some((x) => sameChild(rec, x))) continue
        add(rec)
      } else {
        const k = `${normName(e.player.firstName)}|${normName(e.player.lastName)}`
        if (noDob.has(k)) continue
        noDob.add(k)
      }
      out.push({ key: `e:${e.id}`, participantId: null, firstName: e.player.firstName, lastName: e.player.lastName ?? '', dateOfBirth: e.player.dateOfBirth ?? null, rfa: false, eagles: false, trial: true, sameAs: [] })
    }
  }
  const term = (o.q ?? '').trim().toLowerCase()
  return out
    .filter((k) => {
      const by = birthYearOf(k.dateOfBirth)
      if (o.birthYears?.length && (!by || !o.birthYears.includes(by))) return false
      if (term && !`${k.firstName} ${k.lastName}`.toLowerCase().includes(term)) return false
      return true
    })
    .sort((a, b) => a.firstName.localeCompare(b.firstName) || a.lastName.localeCompare(b.lastName))
}
/** @deprecated kept for older callers — RFA players only */
export const rfaPlayers = (p: Payload, o: { birthYears?: number[]; q?: string } = {}) => tournamentPlayers(p, { ...o, who: 'rfa' })

/** Ticked boxes ("p:<participant>" or "e:<trial entry>") → player ids; a trial player gets a player record + family account. */
export async function resolveInvitees(p: Payload, keys: string[]): Promise<number[]> {
  const { ensureAccount, findOrCreateParticipant } = await import('../lib/accounts')
  const ids: number[] = []
  for (const key of keys) {
    const [kind, raw] = key.split(':')
    const id = Number(raw)
    if (!id) continue
    if (kind === 'p') { ids.push(id); continue }
    if (kind !== 'e') continue
    const e = await p.findByID({ ...q, collection: 'selection-entries', id, depth: 0, disableErrors: true })
    if (!e) continue
    if (rel(e.participant)) { ids.push(rel(e.participant)!); continue }
    if (!e.contact?.email || !e.player?.dateOfBirth) throw new TournamentError(`${e.player?.firstName ?? 'A trial player'} has no parent email or date of birth on their trial form, so they can’t be invited yet.`)
    const { user } = await ensureAccount(p, e.contact)
    const kid = await findOrCreateParticipant(p, user.id, { firstName: e.player.firstName, lastName: e.player.lastName || '-', dateOfBirth: e.player.dateOfBirth, gender: e.player.gender ?? undefined })
    await p.update({ ...q, collection: 'selection-entries', id: e.id, context: { skipOffer: true }, data: { participant: kid.id, account: user.id } })
    ids.push(kid.id)
  }
  return ids
}

// ── Join link (share with a group: families add their own player) ─────────────────────────────

export const joinUrl = (token: string) => `${siteUrl()}/tournaments/join/${token}`

/** Turn a squad's join link on (creating it the first time) or off. */
export async function setJoinLink(p: Payload, squadId: number, open: boolean) {
  const s = (await p.findByID({ collection: 'tournament-squads', id: squadId, ...q })) as TournamentSquad
  const token = s.joinToken || randomBytes(12).toString('base64url')
  return (await p.update({ ...q, collection: 'tournament-squads', id: squadId, data: { joinOpen: open, joinToken: token } })) as TournamentSquad
}

/** The squad behind a join link (null if the link doesn't exist or has been turned off). */
export type PriceLink = NonNullable<TournamentSquad['priceLinks']>[number]

/** Places taken through a special price link (waiting, accepted or confirmed). */
export const linkUses = (token: string, invites: Pick<TournamentInvite, 'joinLink' | 'status'>[]) => invites.filter((i) => i.joinLink === token && ['invited', 'accepted', 'paid'].includes(i.status)).length

/**
 * The squad behind a join link: its own join link (the tournament fee), or one of its special price links
 * (`link`: one named player at that price, used once). `room` is the places that can still be taken from this link.
 */
export async function squadByJoinToken(p: Payload, token: string) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(token)) return null
  let link: PriceLink | null = null
  let s = (await p.find({ ...q, collection: 'tournament-squads', where: { joinToken: { equals: token } }, limit: 1, depth: 0, pagination: false })).docs[0] as TournamentSquad | undefined
  if (s) {
    if (!s.joinOpen) return null
  } else {
    s = (await p.find({ ...q, collection: 'tournament-squads', where: { 'priceLinks.token': { equals: token } }, limit: 1, depth: 0, pagination: false })).docs[0] as TournamentSquad | undefined
    link = s?.priceLinks?.find((l) => l.token === token) ?? null
    if (!s || !link || !link.open || s.removedAt) return null
  }
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(s.tournament)!, depth: 0 })) as RfaTournament
  const { docs: list } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: s.id } }, limit: 500, depth: 0, pagination: false })
  const linkLeft = link ? Math.max(0, 1 - linkUses(token, list)) : Infinity
  return { s, t, list, link, usedUp: Boolean(link) && linkLeft <= 0, room: Math.min(openPlaces(squadLimit(t, s), list), linkLeft), closed: new Date(t.rsvpDeadline) < new Date() }
}

export const USED_LINK = 'This link has already been used to take a place. Contact the Academy if you think that’s a mistake.'
const fullText = (found: { usedUp: boolean; s: Pick<TournamentSquad, 'name'> }) => (found.usedUp ? USED_LINK : `Sorry — ${found.s.name} is full.`)

/** The message that goes with a player's special price link. */
export function priceLinkSms(o: { first: string; squad: string; tournament: string; when: string; fee: string; replyBy: string; url: string }) {
  return plain(`Foundation Academy: ${o.first} is invited to play for us in ${o.squad} at ${o.tournament} (${o.when}) for ${o.fee}. To take the place and pay, use this link by ${o.replyBy}: ${o.url}`)
}

/**
 * A personal link for one player at a special price (e.g. a player with no account, coming only some days).
 * The family opens it, adds their details and pays; it works once. With an email and/or mobile, it's sent to them now.
 */
export async function addPriceLink(p: Payload, squadId: number, o: { firstName: string; lastName: string; price: number; priceNote?: string | null; email?: string | null; mobile?: string | null }) {
  const firstName = o.firstName.trim().slice(0, 60)
  const lastName = o.lastName.trim().slice(0, 60)
  if (!firstName || !lastName) throw new TournamentError('Enter the player’s first and last name.')
  if (!Number.isFinite(o.price) || o.price < 0 || o.price > 10000) throw new TournamentError('Enter the price in dollars, e.g. 60.')
  const email = o.email?.trim().toLowerCase() || null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TournamentError('That email doesn’t look right.')
  const mobile = o.mobile?.trim() ? toE164(o.mobile) : null
  if (o.mobile?.trim() && !mobile) throw new TournamentError('Enter an Australian mobile number, e.g. 0412 345 678.')
  const s = (await p.findByID({ ...q, collection: 'tournament-squads', id: squadId })) as TournamentSquad
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(s.tournament)! })) as RfaTournament
  if (new Date(t.rsvpDeadline) < new Date()) throw new TournamentError('The RSVP deadline has passed — move it later first.')
  const token = randomBytes(12).toString('base64url')
  const link = { token, firstName, lastName, price: Math.round(o.price * 100) / 100, priceNote: o.priceNote?.trim().slice(0, 120) || null, open: true, email, mobile, sentAt: email || mobile ? new Date().toISOString() : null }
  await p.update({ ...q, collection: 'tournament-squads', id: squadId, data: { priceLinks: [...(s.priceLinks ?? []), link] } })
  const url = joinUrl(token)
  const fee = feeText(t, link)
  const replyBy = formatDate(t.rsvpDeadline, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })
  if (email) {
    await sendEmail(p, { to: email, subject: `${firstName} is invited to ${t.name}`, sender: 'academy', html: emailLayout('academy', [{ heading: `${firstName} is invited to ${t.name}`, intro: `We’d love ${esc(firstName)} to play for the Rowville Foundation Academy in <strong>${esc(s.name)}</strong> at ${esc(t.name)}. Use the button below to take the place and pay by ${esc(replyBy)}. You don’t need an account: just add your details.`, rows: detailRows(t, s, link), cta: { label: link.price ? `Take the place & pay $${link.price.toFixed(2)}` : 'Take the place', href: url } }]) }).catch((e) => p.logger.error({ err: e, msg: `Special price link email (squad ${squadId}) failed` }))
  }
  if (mobile) {
    await sendSms(p, { to: mobile, body: priceLinkSms({ first: firstName, squad: s.name, tournament: t.name, when: smsWhen(t), fee: plain(fee), replyBy: `${formatDate(t.rsvpDeadline, { weekday: 'short', day: 'numeric', month: 'short' })} ${timeWord(new Date(t.rsvpDeadline))}`, url }), kind: 'service' }).catch((e) => p.logger.error({ err: e, msg: `Special price link text (squad ${squadId}) failed` }))
  }
  return { token, url, sent: [email && 'email', mobile && 'text'].filter(Boolean) as string[] }
}

/** Turn a special price link off (it stops working) or back on. */
export async function setPriceLinkOpen(p: Payload, squadId: number, token: string, open: boolean) {
  const s = (await p.findByID({ ...q, collection: 'tournament-squads', id: squadId })) as TournamentSquad
  if (!(s.priceLinks ?? []).some((l) => l.token === token)) throw new TournamentError('That link isn’t on this team.')
  await p.update({ ...q, collection: 'tournament-squads', id: squadId, data: { priceLinks: (s.priceLinks ?? []).map((l) => (l.token === token ? { ...l, open } : l)) } })
}

/** Pure: is this player's birth year allowed in the squad? (No years set = any.) */
export const yearAllowed = (years: (number | null | undefined)[] | null | undefined, dob: string | null | undefined) => {
  const ys = (years ?? []).filter((y): y is number => Boolean(y))
  if (!ys.length) return true
  const by = birthYearOf(dob)
  return Boolean(by && ys.includes(by))
}

/**
 * A family joins from the link: their player gets a place exactly as if invited and accepted (fee → payment link;
 * no fee → confirmed). Squad size, RSVP deadline and years of birth are checked. Returns where to send them.
 */
export async function joinSquad(p: Payload, token: string, participantId: number, accountId: number): Promise<{ to: string; status: TournamentInvite['status'] }> {
  const found = await squadByJoinToken(p, token)
  if (!found) throw new TournamentError('This join link has been turned off.')
  const { s, t, list, room, closed, link } = found
  if (closed) throw new TournamentError('The RSVP deadline for this tournament has passed.')
  const kid = (await p.findByID({ ...q, collection: 'participants', id: participantId, depth: 0, disableErrors: true })) as Participant | null
  if (!kid || rel(kid.account) !== accountId) throw new TournamentError('Choose one of your players.')
  // (A player's own special price link: Management already chose them, so their year isn't checked)
  if (!link && !yearAllowed(s.birthYears, kid.dateOfBirth)) throw new TournamentError(`${s.name} is for players born in ${(s.birthYears ?? []).join(' or ')}.`)
  const mine = list.find((i) => rel(i.participant) === kid.id)
  if (mine && ['accepted', 'paid'].includes(mine.status)) return { to: `/tournaments/invite/${mine.token}`, status: mine.status }
  if (!mine && room <= 0) throw new TournamentError(fullText(found))
  if (mine && found.usedUp) throw new TournamentError(fullText(found))
  // From a special price link: the place is at that price, and counts towards the link's places
  const priced = link ? { price: link.price, priceNote: link.priceNote || null, joinLink: token } : {}
  const inv = mine
    ? await p.update({ ...q, collection: 'tournament-invites', id: mine.id, data: { status: 'invited', invitedAt: new Date().toISOString(), ...priced } })
    : await p.create({ ...q, collection: 'tournament-invites', data: { tournament: t.id, squad: s.id, participant: kid.id, account: accountId, playerName: `${kid.firstName} ${kid.lastName}`, birthYear: birthYearOf(kid.dateOfBirth), status: 'invited', token: randomBytes(18).toString('base64url'), invitedAt: new Date().toISOString(), ...priced } })
  const fee = inviteFee(t, inv)
  try {
    const r = await respond(p, inv.token, 'accept')
    // Confirmation email (with the payment link if there's a fee, and an account link for new families)
    const u = (await p.findByID({ ...q, collection: 'users', id: accountId, depth: 0 })) as User
    const { accountLink } = await import('../lib/accounts')
    const acct = await accountLink(p, u)
    const first = kid.firstName
    const paid = r.status === 'paid'
    const teamId = (await p.findByID({ ...q, collection: 'tournament-squads', id: s.id, depth: 0 })).team
    const teamSlug = teamId ? (await p.findByID({ ...q, collection: 'teams', id: rel(teamId)!, depth: 0, disableErrors: true }))?.slug : null
    await sendEmail(p, {
      to: u.email,
      subject: paid ? `${first}’s place in ${s.name} is confirmed — ${t.name}` : `${first} has joined ${s.name} — pay to confirm`,
      html: emailLayout('academy', [
        { ...(paid && teamSlug ? { after: `<a href="${siteUrl()}/teams/${teamSlug}">Open the team page</a> — notices, fixtures and Team Chat from the coach.` } : {}), heading: paid ? `${first} is in ${s.name}` : `${first} has joined ${s.name}`, intro: paid ? `Thanks for joining from the squad link — ${first}’s place at <strong>${t.name}</strong> is confirmed.` : `Thanks for joining from the squad link. ${first}’s place at <strong>${t.name}</strong> is confirmed once the $${fee.toFixed(2)} fee is paid.`, rows: detailRows(t, s, inv), ...(r.payUrl ? { cta: { label: `Pay $${fee.toFixed(2)}`, href: `${siteUrl()}${r.payUrl}` } } : {}) },
        ...(u.activated ? [] : [{ heading: 'Your family account', intro: 'Set up your account to see the tournament details, your payments and your player in one place.', cta: acct }]),
      ]),
      sender: 'academy',
      userId: u.id,
    }).catch((e) => p.logger.error({ err: e, msg: `Tournament join email ${inv.id} failed` }))
    const { record } = await import('../staff-feed/service')
    await record(p, `tournament-join:${inv.id}`, { kind: 'booking', title: `${kid.firstName} ${kid.lastName} joined ${s.name} (${t.name}) from ${link ? `a special price link (${feeText(t, inv)})` : 'the join link'}`, detail: r.status === 'paid' ? 'Place confirmed' : 'Fee to pay to confirm', href: `/management/tournaments/${t.id}/teams/${s.id}` }).catch(() => null)
    return { to: r.payUrl ?? `/tournaments/invite/${inv.token}?done=${r.status}`, status: r.status }
  } catch (e) {
    // Couldn't take the place (e.g. it filled up a moment ago): don't leave a half-made invite holding a place
    if (!mine) await p.delete({ ...q, collection: 'tournament-invites', id: inv.id }).catch(() => null)
    else await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { status: mine.status } }).catch(() => null)
    throw e
  }
}

// ── Team pages (one per squad, like the Eagles team pages) ─────────────────────────────────────

const slugify = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)

/** The squad's team page (created the first time): tournament look, notices, fixtures, tournament info and Team Chat. */
export async function ensureTournamentTeam(p: Payload, squadId: number): Promise<number> {
  const s = (await p.findByID({ ...q, collection: 'tournament-squads', id: squadId, depth: 0 })) as TournamentSquad
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(s.tournament)!, depth: 0 })) as RfaTournament
  const coaches = (s.coaches ?? []).map((c) => rel(c)!).filter(Boolean)
  const info = {
    dates: dateRange(t),
    venues: t.venue ?? undefined,
    schedule: t.arrivalTime ?? undefined,
    whatToBring: t.whatToBring ?? undefined,
    costs: t.fee ? `$${t.fee.toFixed(2)} (paid when you accepted)` : undefined,
  }
  const ageGroup = (s.birthYears ?? []).filter(Boolean).map((y) => `${y}s`).join(' / ') || undefined
  if (s.team) {
    await p.update({ ...q, collection: 'teams', id: rel(s.team)!, data: { name: s.name, event: t.name, coaches, ageGroup, info } })
    return rel(s.team)!
  }
  const base = slugify(`${t.name}-${s.name}`) || `squad-${s.id}`
  let slug = base
  for (let i = 2; (await p.count({ ...q, collection: 'teams', where: { slug: { equals: slug } } })).totalDocs > 0; i++) slug = `${base}-${i}`
  const team = await p.create({ ...q, collection: 'teams', data: { type: 'tournament', name: s.name, slug, event: t.name, season: Number(t.startDate.slice(0, 4)), brand: 'academy', ageGroup, coaches, sections: { info: true, notices: true, fixtures: true, training: false, forum: true }, info } })
  await p.update({ ...q, collection: 'tournament-squads', id: s.id, data: { team: team.id } })
  return team.id
}

/** A confirmed place → the player is on the squad's team page; withdrawn / declined after confirming → taken off it. */
export async function syncInviteTeam(p: Payload, inv: Pick<TournamentInvite, 'id' | 'status' | 'squad' | 'participant' | 'account'>) {
  const participant = rel(inv.participant)
  const account = rel(inv.account)
  if (!participant || !account) return
  const team = await ensureTournamentTeam(p, rel(inv.squad)!)
  if (inv.status === 'paid') {
    const { addMember } = await import('../teams/service')
    await addMember(p, { team, participant, account, source: 'registration' })
  } else {
    const { docs } = await p.find({ ...q, collection: 'team-members', where: { team: { equals: team }, participant: { equals: participant } }, limit: 1, depth: 0, pagination: false })
    if (docs[0]?.active) await p.update({ ...q, collection: 'team-members', id: docs[0].id, data: { active: false } })
  }
}

/** Daily: every confirmed place is on its team page, and team pages are archived a week after the tournament. */
export async function sweepTournamentTeams(p: Payload, now = new Date()) {
  const { docs: paid } = await p.find({ ...q, collection: 'tournament-invites', where: { status: { equals: 'paid' } }, limit: 5000, depth: 0, pagination: false })
  for (const inv of paid) await syncInviteTeam(p, inv).catch((e) => p.logger.error({ err: e, msg: `Tournament team sync ${inv.id} failed` }))
  const { docs: squads } = await p.find({ ...q, collection: 'tournament-squads', where: { team: { exists: true } }, limit: 2000, depth: 1, pagination: false })
  let archived = 0
  for (const s of squads) {
    const t = s.tournament as RfaTournament
    const end = new Date(t.endDate ?? t.startDate).getTime()
    if (now.getTime() > end + 7 * 86_400_000) {
      const team = await p.findByID({ ...q, collection: 'teams', id: rel(s.team)!, depth: 0, disableErrors: true })
      if (team && !team.archived) { await p.update({ ...q, collection: 'teams', id: team.id, data: { archived: true } }); archived++ }
    }
  }
  return { synced: paid.length, archived }
}
