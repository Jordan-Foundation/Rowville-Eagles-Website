import type { Payload } from 'payload'
import type { AcademyCoach, User } from '@/payload-types'
import { attendanceDue } from '../academy/coach-sessions'
import { unreadCount } from '../messaging/service'
import { seenAt } from './seen'
import { outstandingFor } from '../academy/reports/service'
import { loadDateIssues } from './dates-data'
import { foundationAttention } from '../academy/pdr/manage'

/**
 * "Needs attention" counts for the dashboard badges. Every count is a cheap database count, worked out on
 * the server for the signed-in person (refreshed on page load and about once a minute).
 */
const q = { overrideAccess: true } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : (v as number))
const safe = async (f: () => Promise<number>) => {
  try {
    return await f()
  } catch {
    return 0
  }
}

/** Terms collecting availability whose deadline is in the next 2 weeks — only then does missing availability count as outstanding. */
async function termsAwaitingAvailability(p: Payload, now = new Date()) {
  const { docs } = await p.find({ pagination: false, collection: 'academy-terms', where: { status: { in: ['availability', 'open'] }, availabilityDeadline: { greater_than: now.toISOString(), less_than_equal: new Date(now.getTime() + 14 * 86_400_000).toISOString() } }, limit: 10, depth: 0, ...q })
  return docs
}

/** New Team Chat posts by others, per team, since the person last opened that team's page. */
export async function teamChatNew(p: Payload, user: User, teamIds: number[]) {
  if (!teamIds.length) return {} as Record<number, number>
  const seen = await seenAt(p, user.id, teamIds.map((t) => `team:${t}`))
  const out: Record<number, number> = Object.fromEntries(teamIds.map((t) => [t, 0]))
  // Two queries for all teams together (not two per team)
  const { docs: threads } = await p.find({ pagination: false, collection: 'forum-threads', where: { team: { in: teamIds }, removedAt: { exists: false } }, limit: 2000, depth: 0, ...q, select: { author: true, createdAt: true, team: true } })
  const teamOf = new Map(threads.map((x) => [x.id, rel(x.team as never) as number]))
  for (const x of threads) {
    const t = teamOf.get(x.id)!
    if (x.createdAt > seen[`team:${t}`] && rel(x.author) !== user.id) out[t]++
  }
  if (threads.length) {
    const oldest = teamIds.map((t) => seen[`team:${t}`]).sort()[0]
    const { docs: replies } = await p.find({ pagination: false, collection: 'forum-replies', where: { thread: { in: threads.map((x) => x.id) }, removedAt: { exists: false }, createdAt: { greater_than: oldest }, author: { not_equals: user.id } }, limit: 5000, depth: 0, ...q, select: { thread: true, createdAt: true } })
    for (const r of replies) {
      const t = teamOf.get(rel(r.thread as never) as number)
      if (t != null && r.createdAt > seen[`team:${t}`]) out[t]++
    }
  }
  return out
}

export async function coachTeams(p: Payload, user: User) {
  const { docs } = await p.find({ pagination: false, collection: 'teams', where: { coaches: { in: [user.id] }, archived: { not_equals: true } }, limit: 50, depth: 0, ...q, select: { name: true, slug: true, type: true } })
  return docs
}

export type CoachCounts = Record<'messages' | 'sessions' | 'attendance' | 'availability' | 'groups' | 'teams' | 'reviews' | 'reports' | 'camps' | 'reflections' | 'summaries' | 'welcome', number>

export async function coachAttention(p: Payload, user: User, coach: AcademyCoach): Promise<CoachCounts> {
  const seen = await seenAt(p, user.id, ['sessions', 'groups'])
  const [messages, sessions, attendance, availability, groups, teams, reviews] = await Promise.all([
    safe(() => unreadCount(p, { user, side: 'coach', coach })),
    // New sessions booked with this coach since they last opened My sessions, plus small group places
    // still waiting on payment (or the coach's decision)
    safe(async () => {
      const fresh = (await p.count({ collection: 'academy-sessions', where: { coach: { equals: coach.id }, status: { equals: 'scheduled' }, kind: { not_equals: 'group-slot' }, createdAt: { greater_than: seen.sessions }, startsAt: { greater_than: new Date().toISOString() } }, ...q })).totalDocs
      const { docs: open } = await p.find({ pagination: false, collection: 'academy-groups', where: { coach: { equals: coach.id }, status: { in: ['forming', 'shortfall'] } }, limit: 100, depth: 0, ...q, select: { status: true } })
      const unpaid = open.length ? (await p.count({ collection: 'academy-group-invites', where: { group: { in: open.map((g) => g.id) }, status: { in: ['invited', 'overdue', 'declined'] } }, ...q })).totalDocs : 0
      return fresh + unpaid
    }),
    safe(async () => (await attendanceDue(p, coach.id)).length),
    safe(async () => {
      const terms = await termsAwaitingAvailability(p)
      if (!terms.length) return 0
      const { docs } = await p.find({ pagination: false, collection: 'academy-availability', where: { coach: { equals: coach.id }, term: { in: terms.map((t) => t.id) }, submittedAt: { exists: true } }, limit: 20, depth: 0, ...q })
      return terms.length - docs.length
    }),
    // Training times / groups this coach was put on (or that changed) since they last opened My groups
    safe(async () => (await p.count({ collection: 'academy-term-slots', where: { or: [{ coaches: { contains: coach.id } }, { 'groups.coaches': { contains: coach.id } }], updatedAt: { greater_than: seen.groups } }, ...q })).totalDocs),
    safe(async () => Object.values(await teamChatNew(p, user, (await coachTeams(p, user)).map((t) => t.id))).reduce((a, b) => a + b, 0)),
    safe(async () => (await p.count({ collection: 'pdr-submissions', where: { status: { equals: 'pending' } }, ...q })).totalDocs),
  ])
  const reports = await safe(() => outstandingFor(p, user.id))
  // Holiday camps this coach has been asked to and hasn't answered
  const camps = await safe(async () => (await p.count({ collection: 'camp-coaches', where: { coach: { equals: coach.id }, status: { equals: 'invited' } }, ...q })).totalDocs)
  // Submitted match reflections in the coach's teams (last 2 weeks) that this coach hasn't marked Seen
  const reflections = await safe(async () => {
    const mine = await coachTeams(p, user)
    if (!mine.length) return 0
    const { docs } = await p.find({ pagination: false, collection: 'match-reflections', where: { team: { in: mine.map((t) => t.id) }, status: { equals: 'submitted' }, submittedAt: { greater_than: new Date(Date.now() - 14 * 86_400_000).toISOString() } }, limit: 1000, depth: 0, ...q, select: { feedback: true } })
    const held = await (await import('../reflections/service')).heldForWelfare(p, docs.map((r) => r.id))
    return docs.filter((r) => !held.has(r.id) && !(r.feedback ?? []).some((f) => (typeof f.coach === 'object' ? f.coach?.id : f.coach) === user.id)).length
  })
  // Session summaries still to write (last 14 days)
  const summaries = await safe(async () => (await (await import('../academy/summaries/service')).pendingSummaries(p, { coachId: coach.id })).length)
  // New teams this coach has been given that still need a welcome message
  const welcome = await safe(async () => (await p.count({ collection: 'squads', where: { coaches: { contains: user.id }, finalisedAt: { exists: false }, or: [{ welcomeMessage: { exists: false } }, { welcomeMessage: { equals: '' } }] }, ...q })).totalDocs)
  return { messages, sessions, attendance, availability, groups, teams, reviews, reports, camps, reflections, summaries, welcome }
}

export type ManagementCounts = Record<'bookings' | 'payments' | 'cover' | 'availability' | 'terms' | 'selections' | 'messages' | 'store' | 'foundation' | 'consent' | 'reports' | 'dates' | 'promotions' | 'camps' | 'yearly' | 'announcements' | 'invoices' | 'referrals' | 'reflections' | 'coaches' | 'tournaments' | 'summaries', number>

/** Selection interest still waiting for a decision, for one kind of round (Rowville Eagles trials or tournament teams). */
export async function undecidedInterest(p: Payload, kind: 'rowville' | 'tournament') {
  const { docs: rounds } = await p.find({ pagination: false, collection: 'selection-rounds', where: { status: { in: ['open', 'selecting'] }, kind: { equals: kind } }, limit: 50, depth: 0, ...q, select: { title: true } })
  if (!rounds.length) return 0
  // Trialists with no outcome marked yet, plus outcomes marked but not sent yet
  return (await p.count({ collection: 'selection-entries', where: { round: { in: rounds.map((r) => r.id) }, or: [{ status: { in: ['interested', 'trial-booked', 'attended'] }, outcomeQueued: { exists: false } }, { outcomeQueued: { exists: true } }] }, ...q })).totalDocs
}

export async function managementAttention(p: Payload, user: User): Promise<ManagementCounts> {
  const now = new Date().toISOString()
  const seen = await seenAt(p, user.id, ['bookings'])
  const [bookings, payments, cover, availability, terms, selections, messages, store, foundation, consent] = await Promise.all([
    // Families' cancellations since last visit + paid-after-expiry bookings that need a refund
    safe(async () => {
      const [c, r] = await Promise.all([
        p.count({ collection: 'academy-sessions', where: { status: { equals: 'cancelled' }, cancelledBy: { equals: 'family' }, cancelledAt: { greater_than: seen.bookings } }, ...q }),
        p.count({ collection: 'academy-bookings', where: { status: { equals: 'payment_failed' }, paymentMode: { not_equals: 'weekly' } }, ...q }),
      ])
      return c.totalDocs + r.totalDocs
    }),
    safe(async () => (await p.count({ collection: 'academy-bookings', where: { paymentMode: { equals: 'weekly' }, status: { equals: 'payment_failed' } }, ...q })).totalDocs),
    safe(async () => (await p.count({ collection: 'academy-sessions', where: { needsCover: { equals: true }, coverCoach: { exists: false }, status: { in: ['held', 'scheduled'] }, kind: { not_equals: 'group-player' }, startsAt: { greater_than: now } }, ...q })).totalDocs),
    // Coaches who haven't submitted availability for a term that's still collecting it
    safe(async () => {
      const termsDue = await termsAwaitingAvailability(p)
      if (!termsDue.length) return 0
      // Active coach profiles (not every account with the coach role)
      const [coaches, submitted] = await Promise.all([
        p.count({ collection: 'academy-coaches', where: { active: { not_equals: false } }, ...q }),
        p.count({ collection: 'academy-availability', where: { term: { in: termsDue.map((t) => t.id) }, submittedAt: { exists: true } }, ...q }),
      ])
      return Math.max(0, coaches.totalDocs * termsDue.length - submitted.totalDocs)
    }),
    // Academy terms: families waiting for a place + training times/groups with no coach
    safe(async () => {
      const { docs: programs } = await p.find({ pagination: false, collection: 'programs', where: { type: { in: ['academy-term', 'toddler'] }, status: { in: ['open', 'full'] } }, limit: 30, depth: 0, ...q, select: { title: true } })
      if (!programs.length) return 0
      const ids = programs.map((x) => x.id)
      const [waiting, slots] = await Promise.all([
        p.count({ collection: 'academy-registrations', where: { program: { in: ids }, or: [{ status: { equals: 'interest' } }, { and: [{ status: { equals: 'offered' } }, { slot: { exists: false } }] }, { and: [{ status: { equals: 'paid' } }, { slot: { exists: false } }, { yearPick: { not_equals: 'waiting' } }] }] }, ...q }),
        p.find({ pagination: false, collection: 'academy-term-slots', where: { program: { in: ids }, active: { not_equals: false } }, limit: 300, depth: 0, ...q, select: { coaches: true, groups: true } }),
      ])
      const noCoach = slots.docs.reduce((n, s) => {
        const groups = s.groups ?? []
        if (groups.length) return n + groups.filter((g) => !(g.coaches?.length) && !(s.coaches?.length)).length
        return n + (s.coaches?.length ? 0 : 1)
      }, 0)
      return waiting.totalDocs + noCoach
    }),
    // Expressions of interest still waiting for a decision: Rowville Eagles trials (tournaments are counted below)
    safe(() => undecidedInterest(p, 'rowville')),
    safe(() => unreadCount(p, { user, side: 'management' })),
    safe(async () => (await p.count({ collection: 'orders', where: { status: { equals: 'paid' } }, ...q })).totalDocs),
    // Foundation+: videos waiting, past-due players, next month's challenge not ready
    safe(() => foundationAttention(p)),
    safe(async () => (await p.count({ collection: 'users', where: { consentReviewStatus: { equals: 'pending' } }, ...q })).totalDocs),
  ])
  // Reports submitted by coaches, waiting for Management review
  const reports = await safe(async () => (await p.count({ collection: 'player-reports', where: { status: { equals: 'submitted' } }, ...q })).totalDocs)
  const dates = await safe(async () => (await loadDateIssues(p)).length)
  // Promotions scheduled to send, or live and ending within a week
  const promotions = await safe(async () => (await p.count({ collection: 'promotions', where: { or: [{ status: { equals: 'scheduled' } }, { and: [{ status: { equals: 'live' } }, { endsAt: { less_than: new Date(Date.now() + 7 * 86_400_000).toISOString(), greater_than: new Date().toISOString() } }] }] }, ...q })).totalDocs)
  // Holiday camps: short of coaches, over-staffed, declines and no-replies
  const camps = await safe(async () => (await (await import('../camps/staffing')).campsAttention(p)).length)
  // From November: next year's dates still to set up
  const yearly = await safe(async () => {
    const { setupDue } = await import('../academy/yearly')
    const { publishedYears } = await import('../academy/yearly-setup')
    return setupDue(new Date(), await publishedYears(p)) ? 1 : 0
  })
  // "Registrations are open" messages waiting for approval (the first one each year)
  const announcements = await safe(async () => (await p.count({ collection: 'announcements', where: { status: { equals: 'needs-approval' } }, ...q })).totalDocs)
  const invoices = await safe(async () => (await import('../invoices/service')).overdueInvoices(p))
  const referrals = await safe(async () => (await p.count({ collection: 'referral-rewards', where: { status: { in: ['claimed', 'held'] } }, ...q })).totalDocs + (await p.count({ collection: 'referrals', where: { reviewFlag: { exists: true }, status: { equals: 'confirmed' } }, ...q })).totalDocs)
  // Open welfare flags from match reflections
  const reflections = await safe(async () => (await p.count({ collection: 'welfare-flags', where: { status: { equals: 'open' } }, ...q })).totalDocs)
  // Coaches whose WWCC is waiting to be checked
  const coaches = await safe(async () => (await p.count({ collection: 'users', where: { roles: { contains: 'coach' }, 'wwcc.submittedAt': { exists: true }, 'wwcc.checkedAt': { exists: false } }, ...q })).totalDocs)
  const tournaments = await safe(() => undecidedInterest(p, 'tournament'))
  // Session summaries more than 48 hours late
  const summaries = await safe(async () => (await import('../academy/summaries/service')).overdueSummaries(p))
  return { bookings, payments, cover, availability, terms, selections, messages, store, foundation, consent, reports, dates, promotions, camps, yearly, announcements, invoices, referrals, reflections, coaches, tournaments, summaries }
}
