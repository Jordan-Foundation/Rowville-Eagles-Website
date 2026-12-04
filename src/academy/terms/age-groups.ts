/**
 * Academy term age groups (pure — unit tested).
 *
 * Each term program has its own age groups: a label ("U7"), the years of birth in it, and a price per
 * session for 1 a week and for 2 a week. The days and times an age group trains are its training times
 * (academy-term-slots linked by `ageGroup`), so changing a group's days is all it takes for the booking
 * flow, the 2-a-week pairs, session counts and totals to follow.
 *
 * Term total = price per session × the sessions on the chosen days, counted per day from the term's first
 * and last day, minus no-session dates for that day (and any weeks cancelled on the training time).
 * Late joiners pay for the sessions still to come.
 *
 * Terms set up before age groups existed have none stored: their groups are worked out from the training
 * times' years of birth and priced from the program's per-session prices, so nothing changes for them.
 */
import { WEEKDAYS, type Weekday } from '../constants'
import { slotSessions, TERM_CUTOFF_HOURS, yearsLabel, type SlotShape, type TermDates } from './slots'

export type AgeGroup = { key: string; label: string; birthYears: number[]; price1: number | null; price2: number | null }
export type StoredAgeGroup = { key?: string | null; label?: string | null; birthYears?: number[] | null; price1?: number | null; price2?: number | null }
export type AgeGroupProgram = {
  pricingMode?: string | null
  pricePerSession?: number | null
  twoNightPricePerSession?: number | null
  ageGroups?: StoredAgeGroup[] | null
}
export type GroupSlot = SlotShape & { ageGroup?: string | null }

/** Week-day pairs offered for 2 sessions a week. */
export const PAIRS: [Weekday, Weekday][] = [
  ['Monday', 'Wednesday'],
  ['Tuesday', 'Thursday'],
]

const round = (n: number) => Math.round(n * 100) / 100
const years = (ys: number[] | null | undefined) => [...new Set((ys ?? []).map(Number).filter(Number.isFinite))].sort((a, b) => b - a)

/** Key for a group worked out from years of birth: "y2017-2016". */
export const yearsKey = (ys: number[] | null | undefined) => `y${years(ys).join('-')}`

/** "U7", "U8 & U9" → "u7", "u8-u9" (stable key for a new age group). */
export const keyFromLabel = (label: string) =>
  label
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'group'

/** The program uses the per-age-group prices (terms set up from Term 1 2027). */
export const usesAgeGroupPricing = (p: Pick<AgeGroupProgram, 'pricingMode'>) => p.pricingMode === 'age-groups'

/**
 * The program's age groups, oldest first. Stored groups when there are any; otherwise one group per
 * distinct set of years of birth on the training times, priced from the program's per-session prices.
 */
export function ageGroupsOf(program: AgeGroupProgram, slots: Pick<GroupSlot, 'birthYears' | 'ageGroup'>[] = []): AgeGroup[] {
  const stored = (program.ageGroups ?? []).filter((g) => g && (g.birthYears ?? []).length)
  if (stored.length) {
    return stored.map((g) => ({
      key: g.key || keyFromLabel(g.label || yearsLabel(g.birthYears)),
      label: g.label || yearsLabel(g.birthYears),
      birthYears: years(g.birthYears),
      price1: g.price1 ?? null,
      price2: g.price2 ?? null,
    }))
  }
  const price1 = program.pricePerSession ?? null
  const price2 = program.twoNightPricePerSession ?? null
  const seen = new Map<string, AgeGroup>()
  for (const s of slots) {
    const ys = years(s.birthYears)
    if (!ys.length) continue
    const key = yearsKey(ys)
    if (!seen.has(key)) seen.set(key, { key, label: yearsLabel(ys), birthYears: ys, price1, price2 })
  }
  // Oldest first (smallest year of birth)
  return [...seen.values()].sort((a, b) => Math.min(...a.birthYears) - Math.min(...b.birthYears))
}

/** The age group a player born in `birthYear` goes in (by year of birth only — never by age). */
export const ageGroupForYear = (groups: AgeGroup[], birthYear: number) => groups.find((g) => g.birthYears.includes(birthYear)) ?? null

/** The age-group key a training time belongs to (its link, or worked out from its years of birth). */
export const slotGroupKey = (s: Pick<GroupSlot, 'ageGroup' | 'birthYears'>) => s.ageGroup || yearsKey(s.birthYears)

/** A training time's age group. */
export const groupOfSlot = (groups: AgeGroup[], s: Pick<GroupSlot, 'ageGroup' | 'birthYears'>) => {
  const key = slotGroupKey(s)
  return groups.find((g) => g.key === key) ?? groups.find((g) => yearsKey(g.birthYears) === yearsKey(s.birthYears)) ?? null
}

/** The training times of an age group (active ones only), in week order then start time. */
export function slotsOfGroup<S extends GroupSlot>(slots: S[], group: AgeGroup): S[] {
  return slots
    .filter((s) => s.active !== false && (s.ageGroup ? s.ageGroup === group.key : yearsKey(s.birthYears) === yearsKey(group.birthYears)))
    .sort((a, b) => WEEKDAYS.indexOf(a.weekday as Weekday) - WEEKDAYS.indexOf(b.weekday as Weekday) || a.startTime.localeCompare(b.startTime))
}

/** Days an age group trains, in week order. */
export const groupDays = (slots: Pick<GroupSlot, 'weekday'>[]) =>
  WEEKDAYS.filter((d) => slots.some((s) => s.weekday === d))

/** 2-a-week pairs this group can take (both days run). */
export const pairsFor = (days: readonly string[]) => PAIRS.filter(([a, b]) => days.includes(a) && days.includes(b))

/** Price per session for 1 or 2 sessions a week (2 a week falls back to the 1-a-week price when not set). */
export const groupRate = (g: Pick<AgeGroup, 'price1' | 'price2'>, perWeek: 1 | 2) => (perWeek === 2 ? (g.price2 ?? g.price1) : g.price1)

/** Minutes between "HH:MM" times. */
export const minutesBetween = (start: string, end: string) => {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  return m(end) - m(start)
}
/** "1 hr", "1 hr 15 min", "45 min" */
export const lengthLabel = (mins: number) => {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min'
}

/**
 * Sessions on each chosen training time: all of them in the term (minus no-session dates and cancelled
 * weeks), the ones still to come (starting more than 24 hours from now), and the no-session dates skipped.
 */
export function dayCounts(slots: GroupSlot[], term: TermDates, now = new Date()) {
  const cutoff = now.getTime() + TERM_CUTOFF_HOURS * 3_600_000
  return slots.map((slot) => {
    const all = slotSessions(slot, term)
    const on = all.filter((s) => !s.cancelled)
    return {
      slot,
      weekday: slot.weekday as Weekday,
      all: on.length,
      left: on.filter((s) => new Date(s.startsAt).getTime() > cutoff).length,
      skipped: all.filter((s) => s.cancelled).map((s) => ({ date: s.date, note: s.note ?? null })),
      dates: on.map((s) => s.date),
    }
  })
}

/**
 * What a family pays for an age group on the chosen training times: the per-session price (1 or 2 a week)
 * × the sessions still to come on those days, counted per day.
 */
export function groupQuote(group: Pick<AgeGroup, 'price1' | 'price2'>, slots: GroupSlot[], term: TermDates, now = new Date()) {
  const perWeek = (slots.length >= 2 ? 2 : 1) as 1 | 2
  const perSession = groupRate(group, perWeek)
  const days = dayCounts(slots, term, now)
  const count = days.reduce((n, d) => n + d.left, 0)
  const all = days.reduce((n, d) => n + d.all, 0)
  return { perWeek, perSession, days, count, all, total: perSession == null ? 0 : round(perSession * count), lateJoin: count < all }
}

/** Saving per session for 2 a week, e.g. 5 for $25 → $20. */
export const savingPerSession = (g: Pick<AgeGroup, 'price1' | 'price2'>) =>
  g.price1 != null && g.price2 != null && g.price2 < g.price1 ? round(g.price1 - g.price2) : 0

/** Setup warnings for the age groups table: a year in two groups, or a year in the range with no group. */
export function ageGroupWarnings(groups: Pick<AgeGroup, 'label' | 'birthYears'>[]) {
  const out: string[] = []
  const owner = new Map<number, string>()
  for (const g of groups)
    for (const y of g.birthYears) {
      const other = owner.get(y)
      if (other && other !== g.label) out.push(`${y} is in both ${other} and ${g.label}.`)
      else owner.set(y, g.label)
    }
  const all = [...owner.keys()].sort((a, b) => a - b)
  for (let y = all[0]; all.length && y < all[all.length - 1]; y++) if (!owner.has(y)) out.push(`No age group for players born in ${y}.`)
  return out
}

/** Training times of different age groups at the same venue that overlap on the same day. */
export function slotOverlaps(slots: (GroupSlot & { label?: string })[]) {
  const out: string[] = []
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  for (let i = 0; i < slots.length; i++)
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]
      const b = slots[j]
      if (a.active === false || b.active === false || a.weekday !== b.weekday) continue
      if (slotGroupKey(a) === slotGroupKey(b)) continue
      if ((a.venue || '') !== (b.venue || '')) continue
      if (m(a.startTime) < m(b.endTime) && m(b.startTime) < m(a.endTime)) out.push(`${a.label ?? slotGroupKey(a)} and ${b.label ?? slotGroupKey(b)} overlap on ${a.weekday} (${a.startTime}–${a.endTime} and ${b.startTime}–${b.endTime}).`)
    }
  return out
}
