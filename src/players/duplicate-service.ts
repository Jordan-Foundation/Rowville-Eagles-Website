import type { Payload } from 'payload'
import type { Participant } from '@/payload-types'
import { duplicateGroups, sameChild, type ChildRecord } from './duplicates'

const q = { overrideAccess: true, depth: 0, pagination: false } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const fields = { firstName: true, lastName: true, dateOfBirth: true, distinctFrom: true, account: true, memberships: true, status: true, createdAt: true, updatedAt: true } as const

/** For each player record: every record of the same child (itself included), looking at records born a few days either side. */
export async function sameChildRecords(p: Payload, ids: number[]): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>()
  if (!ids.length) return out
  const { docs: kids } = await p.find({ ...q, collection: 'participants', where: { id: { in: ids } }, limit: ids.length, select: fields })
  for (const k of kids as ChildRecord[]) {
    if (!k.dateOfBirth) { out.set(k.id, [k.id]); continue }
    const t = Date.parse(k.dateOfBirth)
    const { docs: near } = await p.find({ ...q, collection: 'participants', where: { dateOfBirth: { greater_than_equal: new Date(t - 2 * 86_400_000).toISOString(), less_than_equal: new Date(t + 2 * 86_400_000).toISOString() } }, limit: 500, select: fields })
    out.set(k.id, [k.id, ...(near as ChildRecord[]).filter((x) => x.id !== k.id && sameChild(k, x)).map((x) => x.id)])
  }
  return out
}

/**
 * Before inviting to a team: one invite per child. Drops a record when another record of the same child is already
 * invited / confirmed in this team, or was also ticked.
 */
export async function oneInvitePerChild(p: Payload, squadId: number, ids: number[]) {
  const same = await sameChildRecords(p, [...new Set(ids)])
  const { docs: invites } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: squadId }, status: { in: ['invited', 'accepted', 'paid'] } }, limit: 1000, select: { participant: true, playerName: true } })
  const inTeam = new Map(invites.map((i) => [rel(i.participant), i.playerName ?? 'This player']))
  const keep: number[] = []
  const already: string[] = []
  let doubled = 0
  for (const id of [...new Set(ids)]) {
    const recs = same.get(id) ?? [id]
    const other = recs.find((r) => r !== id && inTeam.has(r))
    if (other) { already.push(inTeam.get(other)!); continue }
    if (keep.some((k) => recs.includes(k))) { doubled++; continue }
    keep.push(id)
  }
  return { keep, already, doubled }
}

export type DuplicateRecord = Pick<Participant, 'id' | 'firstName' | 'lastName' | 'dateOfBirth' | 'memberships' | 'createdAt' | 'distinctFrom'> & { account?: unknown }

/** Every group of records that look like the same child (active players), biggest groups first. */
export async function allDuplicateGroups(p: Payload) {
  const { docs } = await p.find({ ...q, collection: 'participants', where: { status: { not_equals: 'inactive' } }, limit: 20000, select: fields })
  return duplicateGroups(docs as (ChildRecord & DuplicateRecord)[]).sort((a, b) => b.length - a.length || a[0].firstName.localeCompare(b[0].firstName))
}

/** "Not the same child": these records are never combined again. */
export async function markDistinct(p: Payload, ids: number[]) {
  const { docs } = await p.find({ ...q, collection: 'participants', where: { id: { in: ids } }, limit: ids.length, select: { distinctFrom: true } })
  for (const d of docs) {
    const had = Array.isArray(d.distinctFrom) ? (d.distinctFrom as unknown[]).map(Number) : []
    await p.update({ ...q, collection: 'participants', id: d.id, data: { distinctFrom: [...new Set([...had, ...ids.filter((x) => x !== d.id)])] } })
  }
}
