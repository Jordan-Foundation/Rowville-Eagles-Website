import type { Payload } from 'payload'
import type { RfaTournament, TournamentInvite, TournamentSquad } from '@/payload-types'
import { formatDate } from '@/lib/payload'

const q = { overrideAccess: true, depth: 0, pagination: false } as const
export const relId = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))

/** A tournament with its teams and every invite (one query each). */
export async function loadTournament(p: Payload, id: number) {
  const t = (await p.findByID({ collection: 'rfa-tournaments', id, depth: 0, overrideAccess: true, disableErrors: true })) as RfaTournament | null
  if (!t) return null
  const [{ docs: teams }, { docs: invites }] = await Promise.all([
    p.find({ ...q, collection: 'tournament-squads', where: { tournament: { equals: t.id }, removedAt: { exists: false } }, sort: 'name', limit: 100 }),
    p.find({ ...q, collection: 'tournament-invites', where: { tournament: { equals: t.id } }, sort: 'playerName', limit: 5000 }),
  ])
  const inTeam = (s: Pick<TournamentSquad, 'id'>) => (invites as TournamentInvite[]).filter((i) => relId(i.squad) === s.id)
  return { t, teams: teams as TournamentSquad[], invites: invites as TournamentInvite[], inTeam }
}

/** "Sat 20 – Sun 21 Mar 2027" or "Saturday 20 March 2027". */
export const whenText = (t: Pick<RfaTournament, 'startDate' | 'endDate'>) =>
  t.endDate && t.endDate.slice(0, 10) !== t.startDate.slice(0, 10)
    ? `${formatDate(t.startDate, { weekday: 'short', day: 'numeric', month: 'short' })} – ${formatDate(t.endDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`
    : formatDate(t.startDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

/** Finished = the day after it ended (or started). */
export const isPast = (t: Pick<RfaTournament, 'startDate' | 'endDate'>, now = new Date()) => new Date(t.endDate ?? t.startDate).getTime() + 86_400_000 < now.getTime()
