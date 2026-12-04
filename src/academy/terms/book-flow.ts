/**
 * Data for the Academy card booking flow (/academy/book): the term that's open (or opening next), its
 * age groups and options, and the signed-in family's children.
 */
import type { Payload } from 'payload'
import type { Program, User } from '../../payload-types'
import { birthYearOf } from '../../lib/age-groups'
import { familyKids } from '../../lib/family-kids'
import { programSlots, slotTaken } from './service'
import { termOptions, type TermOptions } from './booking-options'
import { slotSessions } from './slots'
import { flowYear, type FlowYear } from './year-flow'

export const ACADEMY_LOCATION_DEFAULT = 'Park Ridge Reserve, 208 Dandelion Drive, Rowville'

export type FlowKid = { id: number; firstName: string; lastName: string; dob: string; birthYear: number | null; medical: string; emergencyName: string; emergencyPhone: string; photoConsent: boolean; booked: string | null }
export type FlowTerm = { id: number; slug: string; title: string; startDate: string | null; endDate: string | null; location: string; noSession: { date: string; reason: string | null }[] }
export type FlowData =
  | { state: 'open'; term: FlowTerm; options: TermOptions; kids: FlowKid[]; signedIn: boolean; contact: { firstName: string; lastName: string; email: string; phone: string } | null; otherTerms: { slug: string; title: string }[]; fullYear: FlowYear | null }
  | { state: 'closed'; term: FlowTerm | null; opensAt: string | null }

const q = { overrideAccess: true, depth: 0 } as const

export const flowTerm = (p: Program): FlowTerm => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  startDate: p.startDate ?? null,
  endDate: p.endDate ?? null,
  location: p.location || ACADEMY_LOCATION_DEFAULT,
  noSession: (p.noSessionDates ?? []).map((n) => ({ date: n.date, reason: n.reason ?? null })),
})

/** Academy term programs taking bookings now (open, not finished), earliest first. */
export async function bookableTerms(p: Payload, now = new Date()) {
  const { docs } = await p.find({ pagination: false, collection: 'programs', where: { type: { equals: 'academy-term' }, status: { equals: 'open' } }, sort: 'startDate', limit: 10, ...q })
  // Terms priced some other way ($400 a term) keep the older booking form
  return docs.filter((d) => d.pricingMode === 'age-groups' && (!d.endDate || new Date(d.endDate).getTime() > now.getTime()))
}

/** The next term that will open (a draft with an opening date), for "Bookings open [date]". */
export async function nextTerm(p: Payload, now = new Date()) {
  const { docs } = await p.find({ pagination: false, collection: 'programs', where: { type: { equals: 'academy-term' }, status: { equals: 'draft' }, endDate: { greater_than: now.toISOString() } }, sort: 'startDate', limit: 5, ...q })
  return docs[0] ?? null
}

export async function loadFlow(p: Payload, o: { slug?: string | null; user?: Pick<User, 'id' | 'email' | 'firstName' | 'lastName' | 'phone'> | null; now?: Date }): Promise<FlowData> {
  const now = o.now ?? new Date()
  const open = await bookableTerms(p, now)
  const program = (o.slug && open.find((t) => t.slug === o.slug)) || open[0]
  if (!program) {
    const next = await nextTerm(p, now)
    return { state: 'closed', term: next ? flowTerm(next) : null, opensAt: next?.opensAt ?? null }
  }
  const [slots, taken] = await Promise.all([programSlots(p, program.id), slotTaken(p, program.id, now)])
  const options = termOptions(program, slots, taken, now)
  const kids = await familyKids(p, o.user?.id)
  // Children already booked (or being paid for) this term
  const booked = new Map<number, string>()
  if (kids.length) {
    const { docs } = await p.find({ pagination: false, collection: 'academy-registrations', where: { program: { equals: program.id }, participant: { in: kids.map((k) => k.id) }, status: { in: ['paid', 'offered'] } }, limit: 50, ...q })
    for (const r of docs) booked.set(Number(r.participant), r.status === 'paid' ? 'Already booked' : 'Place offered — check your email')
  }
  return {
    state: 'open',
    term: flowTerm(program),
    options,
    kids: kids.map((k) => ({ ...k, birthYear: k.dob ? birthYearOf(k.dob) : null, booked: booked.get(k.id) ?? null })),
    signedIn: !!o.user,
    contact: o.user ? { firstName: o.user.firstName ?? '', lastName: o.user.lastName ?? '', email: o.user.email, phone: o.user.phone ?? '' } : null,
    otherTerms: open.filter((t) => t.id !== program.id).map((t) => ({ slug: t.slug, title: t.title })),
    fullYear: await flowYear(p, program, options).catch((e) => (p.logger.error({ err: e, msg: 'Full-year options failed' }), null)),
  }
}

/** Every session date of a registration's training time (not cancelled), for the confirmation email. */
export function sessionDates(slot: Parameters<typeof slotSessions>[0], term: Parameters<typeof slotSessions>[1], from?: Date) {
  const all = slotSessions(slot, term)
  return {
    on: all.filter((s) => !s.cancelled && (!from || new Date(s.endsAt) > from)),
    off: all.filter((s) => s.noSession),
  }
}
