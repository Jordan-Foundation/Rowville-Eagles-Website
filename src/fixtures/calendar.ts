import { randomBytes } from 'crypto'
import type { Payload } from 'payload'
import type { Team, User } from '@/payload-types'
import { hasRole } from '../access'
import type { CalEvent } from '../lib/ics'
import { teamTitle } from '../teams/service'

/**
 * Team fixtures for people and calendars. Fixtures are for members only, so a calendar link carries the person's
 * own private token (made the first time they see the buttons); it shows that person's teams as they change.
 */

const q = { overrideAccess: true, pagination: false } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))

/** Coaches and Management can see every Foundation team's fixtures. */
export const seesFoundation = (u: Pick<User, 'roles'> | null) => hasRole(u, 'coach', 'admin', 'committee')

/** Teams whose fixtures a person follows: their players' teams (current) and teams they coach. */
export async function followedTeams(p: Payload, user: Pick<User, 'id'>): Promise<Team[]> {
  const [{ docs: members }, { docs: coached }] = await Promise.all([
    p.find({ ...q, collection: 'team-members', where: { account: { equals: user.id }, active: { equals: true } }, depth: 0, limit: 200, select: { team: true } }),
    p.find({ ...q, collection: 'teams', where: { coaches: { in: [user.id] }, archived: { not_equals: true } }, depth: 0, limit: 100 }),
  ])
  const ids = [...new Set(members.map((m) => rel(m.team)!).filter(Boolean))].filter((id) => !coached.some((t) => t.id === id))
  const { docs: mine } = ids.length ? await p.find({ ...q, collection: 'teams', where: { id: { in: ids }, archived: { not_equals: true } }, depth: 0, limit: 200 }) : { docs: [] }
  return [...(mine as Team[]), ...(coached as Team[])]
}

/** Every current Foundation Academy tournament team. */
export async function foundationTeams(p: Payload): Promise<Team[]> {
  const { docs } = await p.find({ ...q, collection: 'teams', where: { type: { equals: 'tournament' }, brand: { equals: 'academy' }, archived: { not_equals: true } }, depth: 0, limit: 500, sort: 'name' })
  return docs as Team[]
}

export type FixtureRow = { key: string; id?: string | null; team: Pick<Team, 'id' | 'name' | 'slug' | 'event' | 'type'>; startsAt: string; endsAt?: string | null; opponent: string; venue?: string | null; round?: string | null; result?: string | null; possible?: boolean | null }

/** All the teams' fixtures in start order (optionally only from `from`). */
export function fixtureRows(teams: Team[], o: { from?: Date } = {}): FixtureRow[] {
  const from = o.from?.toISOString()
  return teams
    .flatMap((t) => (t.fixtures ?? []).filter((f) => !from || (f.endsAt ?? f.startsAt) >= from).map((f) => ({ key: `${t.id}-${f.id ?? f.startsAt}`, id: f.id, team: { id: t.id, name: t.name, slug: t.slug, event: t.event, type: t.type }, startsAt: f.startsAt, endsAt: f.endsAt, opponent: f.opponent, venue: f.venue, round: f.round, result: f.result, possible: f.possible })))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.team.name.localeCompare(b.team.name))
}

/** Calendar events: a tournament game lasts an hour unless it has a finish time; a club game 90 minutes. */
export function fixtureEvents(rows: FixtureRow[], base: string): CalEvent[] {
  return rows.map((f) => ({
    uid: `fx${f.key}@rowvilleeagles`,
    // A possible final says so, so nobody plans around a game the team may not play
    title: f.possible ? `(Possible) ${teamTitle(f.team)}: ${f.round || 'Final'} – ${f.opponent}` : `${teamTitle(f.team)} vs ${f.opponent}${f.round ? ` (${f.round})` : ''}`,
    start: f.startsAt,
    end: f.endsAt ?? new Date(Date.parse(f.startsAt) + (f.team.type === 'tournament' ? 60 : 90) * 60_000).toISOString(),
    location: f.venue,
    description: f.possible ? 'Possible final: only played if the team qualifies. We’ll update this once results are in.' : f.result ? `Result: ${f.result}` : null,
    url: `${base}/teams/${f.team.slug}#fixtures`,
  }))
}

/** The person's private calendar token (made the first time). */
export async function calendarToken(p: Payload, userId: number): Promise<string> {
  const u = (await p.findByID({ collection: 'users', id: userId, depth: 0, overrideAccess: true, select: { calendarToken: true } })) as Pick<User, 'calendarToken'>
  if (u.calendarToken) return u.calendarToken
  const token = randomBytes(24).toString('base64url')
  await p.update({ collection: 'users', id: userId, overrideAccess: true, data: { calendarToken: token } as never })
  return token
}

export async function userByCalendarToken(p: Payload, raw: string): Promise<User | null> {
  const token = raw.replace(/\.ics$/, '')
  if (!/^[\w-]{24,64}$/.test(token)) return null
  const { docs } = await p.find({ ...q, collection: 'users', where: { calendarToken: { equals: token } }, limit: 1, depth: 0 })
  return (docs[0] as User | undefined) ?? null
}

export const calendarFeeds = (base: string, token: string) => ({ mine: `${base}/calendar/teams/${token}.ics`, foundation: `${base}/calendar/foundation/${token}.ics` })
