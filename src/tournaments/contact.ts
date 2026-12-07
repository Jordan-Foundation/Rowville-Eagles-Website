import type { Payload } from 'payload'
import type { MessageLog, TournamentInvite, User } from '@/payload-types'
import { toE164 } from '../lib/sms'

/**
 * Who a tournament invite went to and whether it got through (Players tab warning + the player's Contact page).
 * The family's current email addresses and mobiles are checked against the Message log since the invite was sent.
 */

export type Contact = Pick<User, 'id' | 'firstName' | 'lastName' | 'email' | 'phone' | 'smsOptOut' | 'activated'> & { familyAccount?: User['familyAccount'] }
export type LogRow = Pick<MessageLog, 'id' | 'channel' | 'to' | 'subject' | 'status' | 'error' | 'userId' | 'createdAt' | 'providerId'>
export type Issue = { text: string; channel: 'email' | 'sms' }

const FAILED = new Set(['failed', 'bounced', 'complained', 'skipped-opted-out'])
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** When the invite (or its latest re-send) went out; messages from then on count. */
export const sentSince = (inv: Pick<TournamentInvite, 'invitedAt' | 'createdAt'>) => new Date(Date.parse(inv.invitedAt ?? inv.createdAt) - 5 * 60_000).toISOString()

/** The messages that are about this family: sent to one of them, or to one of their current addresses. */
export function familyLog(logs: LogRow[], people: Contact[], since: string) {
  const ids = new Set(people.map((u) => u.id))
  const addr = new Set(people.flatMap((u) => [lower(u.email), toE164(u.phone) ?? '']).filter(Boolean))
  return logs.filter((m) => m.createdAt >= since && (ids.has(m.userId ?? -1) || addr.has(lower(m.to)))).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * What didn't get through (pure; unit tested). For each current email address / mobile, the latest message
 * since the invite decides: bounced, failed, marked as spam or texts turned off (STOP) is a problem. An invite
 * still waiting for a reply that never reached an address (e.g. after the email was corrected) is too.
 */
export function commsIssues(o: { people: Contact[]; logs: LogRow[]; since: string; waiting: boolean }): Issue[] {
  const out: Issue[] = []
  const log = familyLog(o.logs, o.people, o.since)
  const emails = [...new Set(o.people.map((u) => lower(u.email)).filter(Boolean))]
  const mobiles = [...new Set(o.people.map((u) => toE164(u.phone)).filter((x): x is string => Boolean(x)))]
  for (const e of emails) {
    const last = log.find((m) => m.channel === 'email' && lower(m.to) === e)
    if (last && FAILED.has(last.status ?? '')) out.push({ channel: 'email', text: `Email to ${e} ${last.status === 'bounced' ? 'bounced' : last.status === 'complained' ? 'was marked as spam' : 'didn’t send'}${last.error ? ` (${last.error})` : ''}` })
    else if (!last && o.waiting) out.push({ channel: 'email', text: `The invite hasn’t been emailed to ${e} yet` })
  }
  for (const m of mobiles) {
    const last = log.find((x) => x.channel === 'sms' && x.to === m)
    if (last?.status === 'skipped-opted-out') out.push({ channel: 'sms', text: `No text sent to ${m}: they replied STOP to our texts` })
    else if (last && FAILED.has(last.status ?? '')) out.push({ channel: 'sms', text: `Text to ${m} wasn’t delivered${last.error ? ` (${last.error})` : ''}` })
  }
  if (o.waiting && !mobiles.length) out.push({ channel: 'sms', text: 'No mobile number on file, so no text was sent' })
  return out
}

const q = { depth: 0, overrideAccess: true, pagination: false } as const

/** Each family's people (the account holder first, then anyone linked to it). */
export async function familiesOf(p: Payload, accountIds: number[]): Promise<Map<number, Contact[]>> {
  const ids = [...new Set(accountIds)].filter(Boolean)
  const out = new Map<number, Contact[]>()
  if (!ids.length) return out
  const { docs } = await p.find({ ...q, collection: 'users', where: { or: [{ id: { in: ids } }, { familyAccount: { in: ids } }] }, limit: 1000, select: { firstName: true, lastName: true, email: true, phone: true, smsOptOut: true, activated: true, familyAccount: true } })
  for (const id of ids) {
    const main = (docs as Contact[]).find((u) => u.id === id)
    out.set(id, [...(main ? [main] : []), ...(docs as Contact[]).filter((u) => rel(u.familyAccount) === id && u.id !== id)])
  }
  return out
}

/** The Message log rows for these people since `since`. */
export async function logsFor(p: Payload, people: Contact[], since: string): Promise<LogRow[]> {
  if (!people.length) return []
  const addr = [...new Set(people.flatMap((u) => [u.email, lower(u.email), toE164(u.phone) ?? '']).filter(Boolean))]
  const { docs } = await p.find({
    ...q, collection: 'message-log', sort: '-createdAt', limit: 3000,
    where: { and: [{ createdAt: { greater_than_equal: since } }, { channel: { in: ['email', 'sms'] } }, { or: [{ userId: { in: people.map((u) => u.id) } }, { to: { in: addr } }] }] },
    select: { channel: true, to: true, subject: true, status: true, error: true, userId: true, createdAt: true, providerId: true },
  })
  return docs as LogRow[]
}

/** Problems for every invite in a team (one lookup for the whole list). */
export async function inviteIssues(p: Payload, invites: TournamentInvite[]): Promise<Map<number, Issue[]>> {
  const out = new Map<number, Issue[]>()
  const relevant = invites.filter((i) => ['invited', 'accepted', 'expired'].includes(i.status) && rel(i.account))
  if (!relevant.length) return out
  const families = await familiesOf(p, relevant.map((i) => rel(i.account)!))
  const since = relevant.map(sentSince).sort()[0]
  const logs = await logsFor(p, [...families.values()].flat(), since)
  for (const i of relevant) {
    const issues = commsIssues({ people: families.get(rel(i.account)!) ?? [], logs, since: sentSince(i), waiting: i.status === 'invited' })
    if (issues.length) out.set(i.id, issues)
  }
  return out
}
