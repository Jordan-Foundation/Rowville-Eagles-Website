import type { Payload } from 'payload'
import type { Participant, PaymentPlan, Program, RfaTournament, Team, TournamentSquad, User } from '@/payload-types'
import { birthYearOf, groupLabel } from '../lib/age-groups'

/**
 * Everyone who has paid for a Rowville Eagles registration or an RFA tournament place, from every route:
 * card / payment plan / scholarship bookings, players imported as "paid before the portal", tournament
 * invites (incl. join links) and the older tournament entries. One row per player per registration.
 */

const q = { overrideAccess: true, pagination: false } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const yearOf = (p: Pick<Program, 'title' | 'startDate'> | null | undefined) => Number((p?.startDate ?? '').slice(0, 4)) || Number(String(p?.title ?? '').match(/20\d{2}/)?.[0]) || null

export type PaidRow = {
  key: string
  kind: 'eagles' | 'rfa'
  player: string
  born: number | null
  ageGroup: string
  /** Eagles: registration program; RFA: tournament */
  what: string
  /** Eagles: team; RFA: squad */
  team: string
  season: number | null
  parent: string
  email: string
  phone: string
  paidAt: string | null
  amount: number | null
  how: string
}

const fam = (u: User | null | undefined, c?: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null } | null) => ({
  parent: [c?.firstName ?? u?.firstName, c?.lastName ?? u?.lastName].filter(Boolean).join(' '),
  email: c?.email ?? u?.email ?? '',
  phone: c?.phone ?? u?.phone ?? '',
})

export async function eaglesPaid(p: Payload): Promise<PaidRow[]> {
  const { docs: programs } = await p.find({ ...q, collection: 'programs', where: { type: { equals: 'registration' } }, limit: 200, depth: 0, select: { title: true, startDate: true } })
  const progs = new Map(programs.map((x) => [x.id, x as Program]))
  const out: PaidRow[] = []
  const seen = new Set<string>()
  if (progs.size) {
    const { docs: bookings } = await p.find({ ...q, collection: 'bookings', where: { status: { equals: 'paid' }, program: { in: [...progs.keys()] } }, sort: '-updatedAt', limit: 10000, depth: 1 })
    // The player's team is one level deeper than the booking — look the names up once
    const teamIds = [...new Set(bookings.map((b) => (typeof b.participant === 'object' ? rel((b.participant as Participant).team) : null)).filter((x): x is number => Boolean(x)))]
    const teamNames = new Map(teamIds.length ? (await p.find({ ...q, collection: 'teams', where: { id: { in: teamIds } }, limit: teamIds.length, depth: 0, select: { name: true } })).docs.map((t) => [t.id, t.name]) : [])
    for (const b of bookings) {
      const kid = (typeof b.participant === 'object' ? b.participant : null) as Participant | null
      const prog = progs.get(rel(b.program)!)!
      const key = `${kid?.id ?? `b${b.id}`}|${prog.id}`
      if (seen.has(key)) continue
      seen.add(key)
      const plan = (typeof b.paymentPlan === 'object' ? b.paymentPlan : null) as PaymentPlan | null
      const planPaid = plan ? (plan.instalments ?? []).filter((i) => i.status === 'paid').reduce((s, i) => s + (i.amount ?? 0), 0) : 0
      const dob = kid?.dateOfBirth ?? b.player?.dateOfBirth
      const by = birthYearOf(dob)
      const team = kid?.team ? (typeof kid.team === 'object' ? (kid.team as Team).name : teamNames.get(rel(kid.team)!) ?? '') : ''
      out.push({
        key, kind: 'eagles',
        player: kid ? `${kid.firstName} ${kid.lastName}` : `${b.player?.firstName ?? ''} ${b.player?.lastName ?? ''}`.trim(),
        born: by, ageGroup: by ? groupLabel(by) : '', what: prog.title, team, season: yearOf(prog),
        ...fam(typeof b.account === 'object' ? (b.account as User) : null, b.contact),
        paidAt: b.updatedAt, amount: plan ? plan.total ?? b.amount ?? null : (b.amount ?? null),
        how: plan ? (plan.status === 'completed' ? 'Payment plan — paid in full' : `Payment plan — $${planPaid.toFixed(2)} of $${(plan.total ?? 0).toFixed(2)} paid`) : (b.amount ?? 0) === 0 ? 'Scholarship / no charge' : 'Card',
      })
    }
  }
  // Imported as "paid before the portal"
  const { docs: imported } = await p.find({ ...q, collection: 'participants', where: { 'registrationOffer.status': { equals: 'paid' } }, limit: 10000, depth: 1 })
  for (const k of imported) {
    const prog = (typeof k.registrationOffer?.program === 'object' ? k.registrationOffer.program : progs.get(rel(k.registrationOffer?.program) ?? -1)) as Program | undefined
    const key = `${k.id}|${prog?.id ?? '-'}`
    if (seen.has(key) || [...seen].some((s) => s.startsWith(`${k.id}|`))) continue
    seen.add(key)
    const by = birthYearOf(k.dateOfBirth)
    out.push({
      key, kind: 'eagles', player: `${k.firstName} ${k.lastName}`, born: by, ageGroup: by ? groupLabel(by) : '',
      what: prog?.title ?? 'Club registration', team: k.team && typeof k.team === 'object' ? (k.team as Team).name : '', season: yearOf(prog),
      ...fam(typeof k.account === 'object' ? (k.account as User) : null), paidAt: null, amount: null,
      how: k.imported?.registrationSource === 'imported_paid_offline' ? 'Paid before the portal' : 'Paid',
    })
  }
  return out
}

export async function rfaPaid(p: Payload): Promise<PaidRow[]> {
  const out: PaidRow[] = []
  const { docs: invs } = await p.find({ ...q, collection: 'tournament-invites', where: { status: { equals: 'paid' } }, sort: '-paidAt', limit: 10000, depth: 1 })
  for (const i of invs) {
    const t = i.tournament as RfaTournament
    const s = i.squad as TournamentSquad
    const kid = (typeof i.participant === 'object' ? i.participant : null) as Participant | null
    const by = i.birthYear ?? birthYearOf(kid?.dateOfBirth)
    out.push({
      key: `inv${i.id}`, kind: 'rfa', player: i.playerName ?? (kid ? `${kid.firstName} ${kid.lastName}` : ''), born: by, ageGroup: by ? groupLabel(by) : '',
      what: t?.name ?? '', team: s?.name ?? '', season: Number((t?.startDate ?? '').slice(0, 4)) || null,
      ...fam(typeof i.account === 'object' ? (i.account as User) : null), paidAt: i.paidAt ?? i.respondedAt ?? null,
      amount: i.feeNote ? 0 : (i.price ?? t?.fee ?? 0), how: i.feeNote ? 'No extra charge (in another team)' : `${(i.price ?? t?.fee) ? (i.invoice ? 'Card (invoice)' : 'Paid') : 'No fee — confirmed'}${i.price != null && i.price !== (t?.fee ?? 0) ? ` · special price${i.priceNote ? ` (${i.priceNote})` : ''}` : ''}`,
    })
  }
  // Older tournament entries (selection rounds for a tournament program)
  const { docs: tprogs } = await p.find({ ...q, collection: 'programs', where: { type: { equals: 'tournament' } }, limit: 200, depth: 0, select: { title: true, startDate: true } })
  if (tprogs.length) {
    const { docs: bookings } = await p.find({ ...q, collection: 'bookings', where: { status: { equals: 'paid' }, program: { in: tprogs.map((x) => x.id) } }, limit: 5000, depth: 1 })
    for (const b of bookings) {
      const prog = tprogs.find((x) => x.id === rel(b.program)) as Program
      const by = birthYearOf(b.player?.dateOfBirth)
      out.push({
        key: `b${b.id}`, kind: 'rfa', player: `${b.player?.firstName ?? ''} ${b.player?.lastName ?? ''}`.trim(), born: by, ageGroup: by ? groupLabel(by) : '',
        what: prog?.title ?? '', team: b.player?.teamName ?? '', season: yearOf(prog), ...fam(typeof b.account === 'object' ? (b.account as User) : null, b.contact),
        paidAt: b.updatedAt, amount: b.amount ?? null, how: 'Card',
      })
    }
  }
  return out
}

/** Pure: filter rows by season / event / team / name-or-email search. */
export function filterRows(rows: PaidRow[], f: { season?: number | null; what?: string; team?: string; q?: string }) {
  const term = (f.q ?? '').trim().toLowerCase()
  return rows.filter((r) =>
    (!f.season || r.season === f.season) &&
    (!f.what || r.what === f.what) &&
    (!f.team || r.team === f.team) &&
    (!term || `${r.player} ${r.parent} ${r.email}`.toLowerCase().includes(term)),
  ).sort((a, b) => a.what.localeCompare(b.what) || a.team.localeCompare(b.team) || a.player.localeCompare(b.player))
}

export const CSV_HEADERS = ['Player', 'Born', 'Age group', 'Registration / tournament', 'Team / squad', 'Parent', 'Email', 'Mobile', 'Paid', 'Amount', 'How paid']
export const csvRow = (r: PaidRow) => [r.player, r.born ?? '', r.ageGroup, r.what, r.team, r.parent, r.email, r.phone, r.paidAt ? r.paidAt.slice(0, 10) : '', r.amount ?? '', r.how]
