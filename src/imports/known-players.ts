import type { Payload } from 'payload'

/**
 * "Is this child already in the portal?" — used by both imports (players and EOIs) to warn, never to skip.
 * A child is matched by first name + date of birth, and by last name too when both sides have one,
 * whatever parent email they're under.
 */

const q = { overrideAccess: true } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const lc = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** A stored date (midnight UTC or Melbourne midnight) or "YYYY-MM-DD" → "YYYY-MM-DD". */
export function dobDay(v: string | null | undefined): string | null {
  if (!v) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const t = new Date(v).getTime()
  return Number.isNaN(t) ? null : new Date(t + 12 * 3_600_000).toISOString().slice(0, 10)
}

export type KnownPlayer = { first: string; last: string; dob: string; accountId: number | null; email: string; team: string | null }
export type KnownEoi = { first: string; last: string; dob: string; email: string; reference: string }
export type KnownIndex<T> = Map<string, T[]>

const noLast = (s: string) => !s || s === '-'
const key = (first: string, dob: string) => `${lc(first)}|${dob}`

export function indexBy<T extends { first: string; dob: string }>(list: T[]): KnownIndex<T> {
  const m: KnownIndex<T> = new Map()
  for (const x of list) m.set(key(x.first, x.dob), [...(m.get(key(x.first, x.dob)) ?? []), x])
  return m
}

/** Pure: the entries in the index for this child (same first name + DOB; same last name when both have one). */
export function findKnown<T extends { first: string; last: string; dob: string }>(index: KnownIndex<T>, child: { first: string; last: string; dob: string | null }): T[] {
  if (!child.dob || !child.first) return []
  return (index.get(key(child.first, child.dob)) ?? []).filter((x) => noLast(lc(x.last)) || noLast(lc(child.last)) || lc(x.last) === lc(child.last))
}

/** Every player in the portal, with their family's email and current Eagles team (if any). */
export async function portalPlayers(p: Payload): Promise<KnownIndex<KnownPlayer>> {
  const [{ docs: kids }, { docs: users }, { docs: teams }, { docs: members }] = await Promise.all([
    p.find({ collection: 'participants', limit: 50000, depth: 0, ...q, pagination: false, select: { firstName: true, lastName: true, dateOfBirth: true, account: true } }),
    p.find({ collection: 'users', limit: 50000, depth: 0, ...q, pagination: false, select: { email: true } }),
    p.find({ collection: 'teams', where: { type: { equals: 'rowville' }, archived: { not_equals: true } }, limit: 1000, depth: 0, ...q, pagination: false, select: { name: true } }),
    p.find({ collection: 'team-members', where: { active: { equals: true } }, limit: 50000, depth: 0, ...q, pagination: false, select: { team: true, participant: true } }),
  ])
  const emails = new Map(users.map((u) => [u.id, u.email]))
  const teamNames = new Map(teams.map((t) => [t.id, t.name]))
  const teamOf = new Map<number, string>()
  for (const m of members) {
    const name = teamNames.get(rel(m.team) ?? -1)
    const kid = rel(m.participant)
    if (name && kid) teamOf.set(kid, name)
  }
  return indexBy(
    kids.flatMap((k) => {
      const dob = dobDay(k.dateOfBirth)
      const accountId = rel(k.account)
      return dob ? [{ first: k.firstName ?? '', last: k.lastName ?? '', dob, accountId, email: (accountId && emails.get(accountId)) || '', team: teamOf.get(k.id) ?? null }] : []
    }),
  )
}

/** This season's Eagles EOIs. */
export async function seasonEois(p: Payload, season: number): Promise<KnownIndex<KnownEoi>> {
  const { docs } = await p.find({ collection: 'selection-entries', where: { kind: { equals: 'rowville' }, season: { equals: season } }, limit: 50000, depth: 0, ...q, pagination: false, select: { contact: true, player: true, reference: true } })
  return indexBy(
    docs.flatMap((d) => {
      const dob = dobDay(d.player?.dateOfBirth)
      return dob ? [{ first: d.player?.firstName ?? '', last: d.player?.lastName ?? '', dob, email: lc(d.contact?.email), reference: d.reference ?? '' }] : []
    }),
  )
}
