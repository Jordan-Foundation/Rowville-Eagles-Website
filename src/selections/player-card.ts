import type { Payload } from 'payload'
import type { Participant, SelectionEntry, SelectionRound, Squad, TrialSession, User } from '@/payload-types'
import { formatDate } from '../lib/format'
import { groupLabel } from '../lib/age-groups'
import { playingYear } from './board'
import { DAY_OPTIONS, NIGHT_OPTIONS, isSuccessful, isUnsuccessful } from './flow'

/**
 * Everything shown when a player is clicked on the selection boards (server only; Management checks the role first).
 * Parent contact details are left out unless the viewer may see them.
 */

const q = { overrideAccess: true } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const day = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

export type PlayerCard = Awaited<ReturnType<typeof loadPlayerCard>>

/** Age in whole years today. */
export function ageOn(dob: string, now = new Date()) {
  const d = new Date(dob)
  let a = now.getUTCFullYear() - d.getUTCFullYear()
  if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) a--
  return a
}

export function outcomeLabel(e: Pick<SelectionEntry, 'status' | 'outcomeQueued' | 'needsAnotherTrial' | 'outcomeSentAt'>) {
  if (e.status === 'registered') return 'Successful — registered and paid'
  if (e.status === 'offered' || e.status === 'selected') return 'Successful — offer sent, not paid yet'
  if (e.status === 'unsuccessful') return 'Unsuccessful (sent)'
  if (e.status === 'withdrawn') return 'Withdrawn'
  if (e.status === 'released') return 'Place released (unpaid)'
  if (e.outcomeQueued === 'successful' || e.outcomeQueued === 'selected') return 'Successful — not sent yet'
  if (e.outcomeQueued === 'unsuccessful') return 'Unsuccessful — not sent yet'
  if (e.needsAnotherTrial) return 'Needs another trial'
  return 'No outcome yet'
}

export async function loadPlayerCard(p: Payload, entryId: number, o: { showContacts: boolean }) {
  const e = (await p.findByID({ collection: 'selection-entries', id: entryId, depth: 1, ...q })) as SelectionEntry
  const kid = e.participant && typeof e.participant === 'object' ? (e.participant as Participant) : null
  const round = e.round as SelectionRound
  const dob = kid?.dateOfBirth ?? e.player.dateOfBirth

  // This trial: nights registered and attended
  const { docs: invites } = await p.find({ collection: 'trial-invites', where: { entry: { equals: e.id } }, limit: 50, depth: 1, ...q, pagination: false })
  const trials = invites
    .filter((i) => i.session && typeof i.session === 'object')
    .map((i) => ({ when: (i.session as TrialSession).start, title: (i.session as TrialSession).title, attended: Boolean(i.attended), past: new Date((i.session as TrialSession).start) < new Date() }))
    .sort((a, b) => a.when.localeCompare(b.when))
    .map((t) => ({ label: `${day(t.when)} · ${t.title}`, status: t.attended ? 'Attended' : t.past ? 'Didn’t attend' : 'Booked' }))

  // Notes and ratings
  const { docs: notes } = await p.find({ collection: 'trial-notes', where: { entry: { equals: e.id } }, sort: '-createdAt', limit: 100, depth: 1, ...q, pagination: false })

  // Earlier trials (other rounds) and siblings at the club
  const others = kid ? (await p.find({ collection: 'selection-entries', where: { participant: { equals: kid.id }, id: { not_equals: e.id } }, sort: '-createdAt', limit: 10, depth: 1, ...q, pagination: false })).docs : []
  const accountId = rel(e.account) ?? rel(kid?.account)
  const siblings = accountId ? (await p.find({ collection: 'participants', where: { account: { equals: accountId }, ...(kid ? { id: { not_equals: kid.id } } : {}) }, limit: 10, depth: 0, ...q, pagination: false })).docs : []

  // Shirt number and Foundation+ progress
  let shirt: number | null = null
  let pdr: { tier: string; passed: number; areas: { name: string; passed: number }[] } | null = null
  if (kid) {
    const { activeNumber } = await import('../numbers/service')
    const n = await activeNumber(p, kid.id).catch(() => null)
    shirt = (n as { number?: number } | null)?.number ?? null
    const { docs: prog } = await p.find({ collection: 'pdr-progress', where: { player: { equals: kid.id } }, limit: 500, depth: 1, ...q, pagination: false })
    if (prog.length || kid.pdr?.tier) {
      const byArea = new Map<string, number>()
      for (const x of prog) {
        const name = x.area && typeof x.area === 'object' ? ((x.area as { name?: string }).name ?? 'Area') : 'Area'
        byArea.set(name, (byArea.get(name) ?? 0) + 1)
      }
      pdr = { tier: kid.pdr?.tier ?? 'free', passed: prog.length, areas: [...byArea.entries()].map(([name, passed]) => ({ name, passed })) }
    }
  }

  // Parents (and a second parent sharing the family login)
  let parents: { name: string; phone: string | null; email: string | null }[] = []
  if (o.showContacts) {
    parents = [{ name: `${e.contact.firstName} ${e.contact.lastName}`, phone: e.contact.phone || null, email: e.contact.email || null }]
    if (accountId) {
      const { docs: second } = await p.find({ collection: 'users', where: { familyAccount: { equals: accountId } }, limit: 3, depth: 0, ...q, pagination: false })
      for (const u of second as User[]) parents.push({ name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email, phone: u.phone ?? null, email: u.email })
    }
  }

  const squad = e.squad && typeof e.squad === 'object' ? (e.squad as Squad) : null
  const memberships = (kid?.memberships ?? []) as string[]
  return {
    id: e.id,
    name: `${e.player.firstName} ${e.player.lastName}`,
    photo: null as string | null,
    dob: dob ? formatDate(dob, { day: 'numeric', month: 'long', year: 'numeric' }) : null,
    age: dob ? ageOn(dob) : null,
    birthYear: e.birthYear ?? null,
    playing: groupLabel(playingYear(e)),
    gender: kid?.gender ?? e.player.gender ?? null,
    position: e.position || kid?.football?.position || null,
    club: kid?.football?.currentClub || e.player.previousClub || null,
    status: [memberships.includes('rowville') ? 'Rowville Eagles player' : null, memberships.includes('rfa') ? 'RFA player' : null, memberships.includes('foundation-plus') ? 'Foundation+' : null].filter(Boolean) as string[],
    shirt,
    trials,
    outcome: outcomeLabel(e),
    outcomeOpen: ['interested', 'trial-booked', 'attended'].includes(e.status),
    successful: isSuccessful(e),
    unsuccessful: isUnsuccessful(e),
    team: squad?.name ?? null,
    familyNotes: e.player.notes ?? null,
    notes: notes.map((n) => ({ id: n.id, note: n.note, rating: n.rating ?? null, author: n.author && typeof n.author === 'object' ? [(n.author as User).firstName, (n.author as User).lastName].filter(Boolean).join(' ') || (n.author as User).email : 'Unknown', at: formatDate(n.createdAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) })),
    prefs: e.prefs?.answeredAt ? { nights: NIGHT_OPTIONS.find((x) => x.value === e.prefs?.trainingNights)?.label ?? '—', day: DAY_OPTIONS.find((x) => x.value === e.prefs?.gameDay)?.label ?? '—' } : null,
    previous: others.map((x) => ({ round: (x.round as SelectionRound)?.title ?? 'Earlier trials', outcome: outcomeLabel(x) })),
    siblings: siblings.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, born: s.dateOfBirth ? new Date(s.dateOfBirth).getUTCFullYear() : null })),
    parents,
    contactsHidden: !o.showContacts,
    medical: kid?.medical?.conditions || null,
    pdr,
    profileHref: kid ? `/management/players/${kid.id}` : null,
    round: round?.title ?? '',
  }
}
