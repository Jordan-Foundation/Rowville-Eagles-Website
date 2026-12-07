/**
 * Term setup (pure — unit tested): what Management → Term setup shows for one Academy term.
 *
 * Four steps, each with a done mark: Dates, Age groups & prices, Training times, Open bookings.
 * Nothing here reads the database; the page loads the term, its program and its training times and
 * hands them in.
 */
import { WEEKDAYS, type Weekday } from '../constants'
import { holidaysBetween } from '../vic-holidays'
import { toYmd } from '../term-dates'
import { ageGroupWarnings, ageGroupsOf, groupDays, pairsFor, slotOverlaps, slotsOfGroup, type AgeGroup, type AgeGroupProgram, type GroupSlot } from './age-groups'
import { slotSessions, type NoSessionDate } from './slots'

export type SetupTerm = { startDate?: string | null; endDate?: string | null; availabilityDeadline?: string | null }
export type SetupProgram = AgeGroupProgram & {
  status?: string | null
  perWeek?: string | null
  opensAt?: string | null
  autoOpen?: boolean | null
  noSessionDates?: NoSessionDate[] | null
}
export type StepState = { done: boolean; summary: string; issues: string[] }
export type SetupSteps = { dates: StepState; groups: StepState; times: StepState; coaches: StepState; open: StepState }

type CoachRef = number | { id: number }
/** A training time with the coaches for the whole time and/or for each group within it. */
export type CoachedSlot = GroupSlot & { label?: string; coaches?: CoachRef[] | null; groups?: { id?: string | null; name: string; coaches?: CoachRef[] | null }[] | null }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Public holidays in the term on a training weekday that aren't no-session dates yet. */
export function suggestedNoSessionDates(term: SetupTerm, existing: NoSessionDate[] | null | undefined, weekdays: readonly string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
  if (!term.startDate || !term.endDate) return []
  const have = new Set((existing ?? []).filter((n) => n?.date).map((n) => toYmd(n.date)))
  const days = WEEKDAYS.map((d, i) => (weekdays.includes(d) ? (i + 1) % 7 : -1)).filter((d) => d >= 0)
  return holidaysBetween(toYmd(term.startDate), toYmd(term.endDate), days).filter((h) => !have.has(h.date))
}

/**
 * Sessions an age group gets in the term: for 1 a week, the fewest and most on any one of its days;
 * for 2 a week, the fewest and most on any Mon & Wed / Tue & Thu pair it trains on (null if none).
 */
export function groupSessionRange(group: AgeGroup, slots: GroupSlot[], term: SetupTerm & { noSessionDates?: NoSessionDate[] | null }) {
  const mine = slotsOfGroup(slots, group)
  const perDay = new Map<string, number>()
  for (const d of groupDays(mine)) {
    // The most sessions any training time on that day has (times on one day share the same dates)
    const counts = mine.filter((s) => s.weekday === d).map((s) => slotSessions(s, term).filter((x) => !x.cancelled).length)
    perDay.set(d, Math.max(...counts))
  }
  const ones = [...perDay.values()]
  const twos = pairsFor([...perDay.keys()]).map(([a, b]) => (perDay.get(a) ?? 0) + (perDay.get(b) ?? 0))
  const range = (xs: number[]) => (xs.length ? { min: Math.min(...xs), max: Math.max(...xs) } : null)
  return { one: range(ones), two: range(twos), days: [...perDay.keys()] as Weekday[] }
}

/** "$200" or "$180–$200" for a price × a session range. */
export function totalRange(price: number | null | undefined, r: { min: number; max: number } | null) {
  if (price == null || !r) return null
  const f = (n: number) => `$${(Math.round(n * price * 100) / 100).toLocaleString('en-AU', { minimumFractionDigits: Number.isInteger(n * price) ? 0 : 2, maximumFractionDigits: 2 })}`
  return r.min === r.max ? f(r.min) : `${f(r.min)}–${f(r.max)}`
}

/**
 * Age groups carried forward from another term: the same labels, keys and prices, each group's years of birth
 * moved on by the years between the two terms (Term 4 2026 → Term 1 2027 = a year older).
 */
export function carryGroups(groups: AgeGroup[], years: number): AgeGroup[] {
  return groups.map((g) => ({ ...g, birthYears: g.birthYears.map((y) => y + years) }))
}

/**
 * Coaches for each training time that's taking bookings: a time is covered when it has a coach for the whole
 * time, or when it's split into groups and every group has a coach.
 */
export function coachCoverage(slots: CoachedSlot[], groups: Pick<AgeGroup, 'key' | 'label'>[] = []) {
  const active = slots.filter((s) => s.active !== false)
  const missing: string[] = []
  let covered = 0
  for (const s of active) {
    const name = `${groups.find((g) => g.key === s.ageGroup)?.label ?? s.label ?? ''} ${s.weekday} ${s.startTime}`.trim()
    const whole = (s.coaches ?? []).length > 0
    const empty = (s.groups ?? []).filter((g) => !(g.coaches ?? []).length)
    if (whole || ((s.groups ?? []).length > 0 && !empty.length)) covered++
    else if ((s.groups ?? []).length) missing.push(...empty.map((g) => `${name}, ${g.name}: no coach yet.`))
    else missing.push(`${name}: no coach yet.`)
  }
  return { total: active.length, covered, missing }
}

/** The done marks and what still needs doing, step by step. */
export function setupSteps(term: SetupTerm, program: SetupProgram | null, slots: CoachedSlot[], now = new Date()): SetupSteps {
  const datesSet = Boolean(term.startDate && term.endDate)
  const suggested = suggestedNoSessionDates(term, program?.noSessionDates)
  const dates: StepState = {
    done: datesSet && Boolean(term.availabilityDeadline),
    summary: datesSet ? plural((program?.noSessionDates ?? []).length, 'no-session date') : 'Add the first and last day',
    issues: [
      ...(datesSet ? [] : ['Add the term’s first and last day.']),
      ...(term.availabilityDeadline ? [] : ['Add the coach availability deadline.']),
      ...suggested.map((h) => `${h.name} (${h.date}) falls in the term — add it as a no-session date if there’s no training.`),
    ],
  }
  if (!program) {
    const none: StepState = { done: false, summary: 'No term program yet', issues: ['Create the term program first.'] }
    return { dates, groups: none, times: none, coaches: none, open: none }
  }
  const ageGroups = program.pricingMode === 'age-groups' ? ageGroupsOf(program) : []
  const twoAWeek = (program.perWeek ?? '1-2') !== '1'
  const groupIssues = [
    ...(program.pricingMode === 'age-groups' ? [] : ['This term uses the older pricing — switch it to age-group pricing to use the new booking page.']),
    ...(program.pricingMode === 'age-groups' && !ageGroups.length ? ['Add at least one age group.'] : []),
    ...ageGroups.filter((g) => g.price1 == null).map((g) => `${g.label}: add the price for 1 a week.`),
    ...(twoAWeek ? ageGroups.filter((g) => g.price2 == null).map((g) => `${g.label}: add the price for 2 a week (or offer 1 a week only).`) : []),
    ...ageGroupWarnings(ageGroups),
  ]
  const groups: StepState = { done: !groupIssues.length, summary: ageGroups.length ? ageGroups.map((g) => g.label).join(' · ') : 'No age groups yet', issues: groupIssues }
  const active = slots.filter((s) => s.active !== false)
  const timeIssues = [
    ...ageGroups.filter((g) => !slotsOfGroup(active, g).length).map((g) => `${g.label}: add a training time.`),
    ...(twoAWeek ? ageGroups.filter((g) => slotsOfGroup(active, g).length && !pairsFor(groupDays(slotsOfGroup(active, g))).length).map((g) => `${g.label} can only book 1 a week — 2 a week needs Mon & Wed or Tue & Thu.`) : []),
    ...slotOverlaps(active.map((s) => ({ ...s, label: ageGroups.find((g) => g.key === s.ageGroup)?.label ?? s.label }))),
  ]
  // Only the missing-time issues stop the step being done; the others are worth a look
  const timesDone = ageGroups.length > 0 && ageGroups.every((g) => slotsOfGroup(active, g).length)
  const times: StepState = { done: timesDone, summary: plural(active.length, 'training time'), issues: timeIssues }
  const cover = coachCoverage(slots, ageGroups)
  const coaches: StepState = {
    done: timesDone && cover.total > 0 && cover.covered === cover.total,
    summary: cover.total ? `${cover.covered} of ${plural(cover.total, 'time')} with coaches` : 'No training times yet',
    issues: cover.total ? cover.missing : ['Add the training times first.'],
  }
  const opensAt = program.opensAt ? new Date(program.opensAt) : null
  const scheduled = program.status === 'draft' && program.autoOpen !== false && opensAt && opensAt > now
  const isOpen = program.status === 'open' || program.status === 'full'
  const open: StepState = {
    done: isOpen || Boolean(scheduled),
    summary: isOpen ? 'Taking bookings' : scheduled ? 'Opens on its own' : program.status === 'closed' ? 'Closed' : 'Not open yet',
    issues: isOpen || scheduled ? [] : ['Choose when bookings open, or open them now.'],
  }
  return { dates, groups, times, coaches, open }
}
