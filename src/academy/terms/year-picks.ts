/**
 * Academy full year with day picks (pure — unit tested).
 *
 * The full year is 2 sessions a week in Terms 1 and 4 and 1 a week in Terms 2 and 3. Families choose their
 * Term 1 days when they book and pay for the whole year then. Each later term is charged at the most sessions
 * any of the age group's days (or pairs) has that term; 4 weeks before it starts they pick their day(s), and
 * if the day they pick has fewer sessions the difference comes back as account credit. With only one option
 * they're placed on it; if they haven't picked 1 week before, they're placed on the same day as last term
 * (or one of their Term 1 days) — or Management places them.
 */
import { WEEKDAYS, type Weekday } from '../constants'
import { ageGroupForYear, ageGroupsOf, dayCounts, groupDays, groupRate, pairsFor, PAIRS, slotsOfGroup, type AgeGroup, type AgeGroupProgram, type GroupSlot } from './age-groups'
import type { GroupOption, SlotOption } from './booking-options'
import type { TermDates } from './slots'

/** Sessions a week in each term of the full year (Terms 1–4). */
export const YEAR_PATTERN = [2, 1, 1, 2] as const
export const PICK_OPEN_DAYS = 28
export const PICK_REMIND_DAYS = 14
export const PICK_AUTO_DAYS = 7
const DAY = 86_400_000
const round = (n: number) => Math.round(n * 100) / 100
const TRAINING_DAYS: Weekday[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday']

/** When a later term's pick window opens, when the reminder goes, and when unpicked players are placed. */
export function pickWindow(term: Pick<TermDates, 'startDate'>) {
  if (!term.startDate) return null
  const start = new Date(term.startDate).getTime()
  return { opens: new Date(start - PICK_OPEN_DAYS * DAY), remind: new Date(start - PICK_REMIND_DAYS * DAY), auto: new Date(start - PICK_AUTO_DAYS * DAY) }
}

/** The most sessions any of these days (1 a week) or pairs (2 a week) has across the term. */
export function mostSessions(term: TermDates, groupKey: string, days: readonly string[], perWeek: 1 | 2) {
  const shapes: GroupSlot[] = days.map((weekday, i) => ({ id: -(i + 1), weekday, startTime: '17:00', endTime: '18:00', ageGroup: groupKey }))
  const counts = new Map(dayCounts(shapes, term, new Date(0)).map((c) => [c.weekday as string, c.all]))
  if (perWeek === 1) {
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
    return { sessions: best?.[1] ?? 0, days: best ? [best[0]] : [] }
  }
  const pairs = pairsFor(days).length ? pairsFor(days) : PAIRS
  const best = pairs.map((p) => ({ p, n: (counts.get(p[0]) ?? 0) + (counts.get(p[1]) ?? 0) })).sort((a, b) => b.n - a.n)[0]
  return { sessions: best?.n ?? 0, days: best ? [...best.p] : [] }
}

export type LaterCharge = { termId: number; title: string; perWeek: 1 | 2; sessions: number; rate: number; amount: number; days: string[]; startDate: string | null; pickFrom: string | null; set: boolean }
type LaterTerm = AgeGroupProgram & TermDates & { id: number; title: string }

/**
 * What a later term costs in the full year: the group's rate for that many sessions a week × the most
 * sessions. Uses that term's age groups and days once they're set up, otherwise Term 1's prices and Mon–Thu.
 */
export function laterCharge(term: LaterTerm, slots: GroupSlot[], birthYear: number, perWeek: 1 | 2, fallback: Pick<AgeGroup, 'price1' | 'price2'>): LaterCharge {
  const active = slots.filter((s) => s.active !== false)
  const g = ageGroupForYear(ageGroupsOf(term, active), birthYear)
  const mine = g ? slotsOfGroup(active, g) : []
  const days = mine.length ? groupDays(mine) : TRAINING_DAYS
  const most = mostSessions(term, g?.key ?? '', days, perWeek)
  const rate = (g ? groupRate(g, perWeek) : null) ?? groupRate(fallback, perWeek) ?? 0
  return { termId: term.id, title: term.title, perWeek, sessions: most.sessions, rate, amount: round(rate * most.sessions), days: most.days, startDate: term.startDate ?? null, pickFrom: pickWindow(term)?.opens.toISOString() ?? null, set: mine.length > 0 }
}

/** Every choice a family has for a term: one training time (1 a week), or one on each day of a pair (2 a week). */
export function pickChoices(g: GroupOption, perWeek: 1 | 2): SlotOption[][] {
  const open = (day: string) => g.days.find((d) => d.weekday === day)?.slots.filter((s) => !s.full && s.bookable) ?? []
  if (perWeek === 1) return g.days.flatMap((d) => open(d.weekday).map((s) => [s]))
  return g.pairs.flatMap(([a, b]) => open(a).flatMap((x) => open(b).map((y) => [x, y])))
}

type DayTime = { weekday: string; startTime?: string | null }
const byWeek = (a: string, b: string) => WEEKDAYS.indexOf(a as Weekday) - WEEKDAYS.indexOf(b as Weekday)

/**
 * No pick by the deadline: the same day as last term, or one of their Term 1 days (1 a week); their Term 1
 * pair, or the pair with last term's day (2 a week). The same start time is preferred. Null → Management places.
 */
export function fallbackChoice(g: GroupOption, perWeek: 1 | 2, o: { last: DayTime[]; term1: DayTime[] }): SlotOption[] | null {
  const choices = pickChoices(g, perWeek)
  const prefs = [...o.last, ...o.term1]
  const timeScore = (c: SlotOption[]) => c.filter((s) => prefs.some((p) => p.weekday === s.weekday && p.startTime === s.startTime)).length
  const best = (list: SlotOption[][]) => list.sort((a, b) => timeScore(b) - timeScore(a))[0] ?? null
  if (perWeek === 1) {
    for (const p of prefs) {
      const c = best(choices.filter((x) => x[0].weekday === p.weekday))
      if (c) return c
    }
    return null
  }
  const t1 = [...new Set(o.term1.map((d) => d.weekday))].sort(byWeek).join()
  const same = best(choices.filter((x) => x.map((s) => s.weekday).sort(byWeek).join() === t1))
  if (same) return same
  for (const p of o.last) {
    const c = best(choices.filter((x) => x.some((s) => s.weekday === p.weekday)))
    if (c) return c
  }
  return null
}

/** Credit when the day(s) picked have fewer sessions than the term was charged at (after the full-year discount). */
export function pickCredit(charged: number, actual: number, rate: number, discountPct: number) {
  const sessions = Math.max(0, charged - actual)
  return { sessions, amount: round(sessions * rate * (1 - Math.min(100, Math.max(0, discountPct)) / 100)) }
}

/** Split an amount across rows so the parts add up exactly. */
export function splitAmount(total: number, parts: number) {
  if (parts <= 1) return [round(total)]
  const each = round(total / parts)
  return [...Array.from({ length: parts - 1 }, () => each), round(total - each * (parts - 1))]
}
