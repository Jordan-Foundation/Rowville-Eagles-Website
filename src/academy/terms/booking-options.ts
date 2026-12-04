/**
 * What the card booking flow offers (pure — unit tested): for each age group of a term, its days and times,
 * the 2-a-week pairs, session counts per day (after no-session dates), places left and prices.
 * Everything comes from the term's setup — nothing about ages, days or prices is fixed here.
 */
import { WEEKDAYS, type Weekday } from '../constants'
import { localYmd } from '../../lib/time'
import { ageGroupsOf, dayCounts, groupRate, lengthLabel, minutesBetween, PAIRS, savingPerSession, slotsOfGroup, type AgeGroupProgram, type GroupSlot } from './age-groups'
import { spotsLeft, timeRange, TERM_MIN_SESSIONS, type TermDates } from './slots'

export type SlotOption = {
  id: number
  weekday: Weekday
  startTime: string
  time: string
  venue: string | null
  remaining: number | null
  full: boolean
  bookable: boolean
  all: number
  left: number
  dates: string[]
  skipped: { date: string; note: string | null }[]
}
export type DayOption = { weekday: Weekday; slots: SlotOption[]; full: boolean }
export type GroupOption = {
  key: string
  label: string
  birthYears: number[]
  length: string
  price1: number | null
  price2: number | null
  saving: number
  days: DayOption[]
  pairs: [Weekday, Weekday][]
  /** 2 a week is offered this term (setting on the term, and the group runs on both days of a pair) */
  twoAWeek: boolean
}
export type TermOptions = { groups: GroupOption[]; years: number[] }

export type OptionsProgram = AgeGroupProgram & TermDates & { perWeek?: string | null }

/** Booking options for every age group of the term. */
export function termOptions(program: OptionsProgram, slots: GroupSlot[], taken: Map<number, number>, now = new Date()): TermOptions {
  const active = slots.filter((s) => s.active !== false)
  const groups = ageGroupsOf(program, active).map((g): GroupOption => {
    const mine = slotsOfGroup(active, g)
    const counts = new Map(dayCounts(mine, program, now).map((c) => [c.slot.id, c]))
    const days: DayOption[] = WEEKDAYS.filter((d) => mine.some((s) => s.weekday === d)).map((weekday) => {
      const opts = mine
        .filter((s) => s.weekday === weekday)
        .map((s): SlotOption => {
          const c = counts.get(s.id)!
          const remaining = spotsLeft(s, taken.get(s.id) ?? 0)
          return { id: s.id, weekday, startTime: s.startTime, time: timeRange(s), venue: s.venue ?? null, remaining, full: remaining === 0, bookable: c.left >= TERM_MIN_SESSIONS, all: c.all, left: c.left, dates: c.dates.filter((d) => d >= localYmd(now)), skipped: c.skipped }
        })
      return { weekday, slots: opts, full: opts.every((o) => o.full) }
    })
    const mins = mine.length ? minutesBetween(mine[0].startTime, mine[0].endTime) : 0
    const pairs = PAIRS.filter(([a, b]) => days.some((d) => d.weekday === a) && days.some((d) => d.weekday === b))
    return {
      key: g.key,
      label: g.label,
      birthYears: g.birthYears,
      length: mins ? lengthLabel(mins) : '',
      price1: g.price1,
      price2: g.price2 ?? g.price1,
      saving: savingPerSession(g),
      days,
      pairs,
      twoAWeek: program.perWeek !== '1' && pairs.length > 0 && groupRate(g, 2) != null,
    }
  })
  const years = [...new Set(groups.flatMap((g) => g.birthYears))].sort((a, b) => b - a)
  return { groups, years }
}

/** The group for a year of birth. */
export const optionForYear = (o: TermOptions, year: number) => o.groups.find((g) => g.birthYears.includes(year)) ?? null

/** Total for the chosen training times (1 or 2 a week): price per session × sessions still to come on each. */
export function choiceTotal(g: Pick<GroupOption, 'price1' | 'price2'>, chosen: Pick<SlotOption, 'left'>[]) {
  const perSession = chosen.length >= 2 ? (g.price2 ?? g.price1) : g.price1
  const count = chosen.reduce((n, s) => n + s.left, 0)
  return { perSession, count, total: perSession == null ? 0 : Math.round(perSession * count * 100) / 100 }
}

/** The pair a 2-a-week family can take, or a reason they can't. */
export function pairStatus(g: GroupOption, pair: [Weekday, Weekday]) {
  const days = pair.map((d) => g.days.find((x) => x.weekday === d))
  if (days.some((d) => !d)) return 'missing' as const
  if (days.some((d) => d!.full)) return 'full' as const
  return 'open' as const
}

/** Checks a choice from the browser against the options (the server never trusts the page). */
export function validChoice(g: GroupOption, slotIds: number[]): { ok: true; slots: SlotOption[] } | { ok: false; reason: string } {
  const all = g.days.flatMap((d) => d.slots)
  const chosen = slotIds.map((id) => all.find((s) => s.id === id))
  if (!chosen.length || chosen.length > 2 || chosen.some((s) => !s)) return { ok: false, reason: 'Please choose your day again.' }
  const picked = chosen as SlotOption[]
  if (picked.some((s) => s.full)) return { ok: false, reason: 'Sorry, that day just filled up — please choose another or join the waitlist.' }
  if (picked.some((s) => !s.bookable)) return { ok: false, reason: 'There aren’t enough sessions left this term on that day.' }
  if (picked.length === 2) {
    if (!g.twoAWeek) return { ok: false, reason: `2 sessions a week isn’t offered for ${g.label} this term.` }
    const days = picked.map((s) => s.weekday).sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b))
    if (!g.pairs.some(([a, b]) => a === days[0] && b === days[1])) return { ok: false, reason: '2 sessions a week is Monday & Wednesday or Tuesday & Thursday.' }
  }
  return { ok: true, slots: picked }
}
