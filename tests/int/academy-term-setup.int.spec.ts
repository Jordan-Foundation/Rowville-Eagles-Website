import { describe, expect, it } from 'vitest'
import { carryGroups, coachCoverage, groupSessionRange, setupSteps, suggestedNoSessionDates, totalRange } from '@/academy/terms/term-setup'
import { ageGroupPriceLine, bookPath, groupPriceRows } from '@/academy/terms/announce-text'
import { ageGroupsOf } from '@/academy/terms/age-groups'

// Term 1 2027: Mon 25 Jan – Thu 25 Mar (Labour Day Mon 8 Mar; Australia Day Tue 26 Jan)
const T1 = { startDate: '2027-01-24T13:00:00.000Z', endDate: '2027-03-24T13:00:00.000Z', availabilityDeadline: '2027-01-03T09:00:00.000Z' }
const GROUPS = [
  { key: 'u10-u11', label: 'U10 & U11', birthYears: [2017, 2016], price1: 25, price2: 20 },
  { key: 'u12-u14', label: 'U12–U14', birthYears: [2015, 2014, 2013], price1: 25, price2: 20 },
]
let id = 0
const slot = (ageGroup: string, weekday: string, extra: Record<string, unknown> = {}) => ({ id: ++id, ageGroup, weekday, startTime: '18:30', endTime: '19:45', birthYears: GROUPS.find((g) => g.key === ageGroup)!.birthYears, active: true, ...extra })
const program = (over: Record<string, unknown> = {}) => ({ pricingMode: 'age-groups', perWeek: '1-2', status: 'draft', ageGroups: GROUPS, noSessionDates: [] as { date: string; reason?: string }[], ...over })
const NOW = new Date('2026-12-05T00:00:00Z')

describe('no-session date suggestions', () => {
  it('weekday public holidays in the term', () => {
    expect(suggestedNoSessionDates(T1, []).map((h) => h.name)).toEqual(['Australia Day', 'Labour Day'])
  })
  it('dates already added are not suggested again', () => {
    expect(suggestedNoSessionDates(T1, [{ date: '2027-03-07T13:00:00.000Z', reason: 'Labour Day' }]).map((h) => h.name)).toEqual(['Australia Day'])
  })
  it('only the weekdays asked for', () => {
    expect(suggestedNoSessionDates(T1, [], ['Monday', 'Wednesday']).map((h) => h.name)).toEqual(['Labour Day'])
  })
})

describe('sessions and totals per age group', () => {
  const slots = [slot('u10-u11', 'Monday'), slot('u10-u11', 'Wednesday'), slot('u12-u14', 'Tuesday')]
  const term = { ...T1, noSessionDates: [{ date: '2027-03-07T13:00:00.000Z', reason: 'Labour Day' }] }
  it('1 a week: fewest and most on one day; 2 a week: the pairs it trains', () => {
    const g = ageGroupsOf(program())
    expect(groupSessionRange(g[0], slots, term)).toMatchObject({ one: { min: 8, max: 9 }, two: { min: 17, max: 17 }, days: ['Monday', 'Wednesday'] })
    expect(groupSessionRange(g[1], slots, term)).toMatchObject({ one: { min: 9, max: 9 }, two: null })
  })
  it('price × sessions', () => {
    expect(totalRange(25, { min: 8, max: 9 })).toBe('$200–$225')
    expect(totalRange(20, { min: 17, max: 17 })).toBe('$340')
    expect(totalRange(17.5, { min: 9, max: 9 })).toBe('$157.50')
    expect(totalRange(null, { min: 1, max: 1 })).toBeNull()
  })
})

describe('copy from another term', () => {
  it('a year on: everyone a year older, same keys and prices', () => {
    expect(carryGroups(ageGroupsOf(program()), 1)[0]).toEqual({ key: 'u10-u11', label: 'U10 & U11', birthYears: [2018, 2017], price1: 25, price2: 20 })
  })
})

describe('done marks', () => {
  it('nothing set up yet', () => {
    const s = setupSteps({ startDate: null, endDate: null }, null, [], NOW)
    expect([s.dates.done, s.groups.done, s.times.done, s.open.done]).toEqual([false, false, false, false])
    expect(s.groups.issues).toEqual(['Create the term program first.'])
  })
  it('all done: dates, groups priced, a time each, opening scheduled', () => {
    const s = setupSteps(T1, program({ opensAt: '2026-12-10T09:00:00.000Z', autoOpen: true }), [slot('u10-u11', 'Monday'), slot('u10-u11', 'Wednesday'), slot('u12-u14', 'Tuesday'), slot('u12-u14', 'Thursday')], NOW)
    expect([s.dates.done, s.groups.done, s.times.done, s.open.done]).toEqual([true, true, true, true])
    expect(s.open.summary).toBe('Opens on its own')
  })
  it('missing prices, missing times, no 2-a-week pair, older pricing', () => {
    const s = setupSteps(T1, program({ ageGroups: [{ ...GROUPS[0], price2: null }, GROUPS[1]] }), [slot('u10-u11', 'Monday')], NOW)
    expect(s.groups.done).toBe(false)
    expect(s.groups.issues).toContain('U10 & U11: add the price for 2 a week (or offer 1 a week only).')
    expect(s.times.done).toBe(false)
    expect(s.times.issues).toEqual(['U12–U14: add a training time.', 'U10 & U11 can only book 1 a week — 2 a week needs Mon & Wed or Tue & Thu.'])
    expect(setupSteps(T1, program({ perWeek: '1', ageGroups: [{ ...GROUPS[0], price2: null }] }), [slot('u10-u11', 'Monday')], NOW).groups.done).toBe(true)
    expect(setupSteps(T1, program({ pricingMode: 'per-term' }), [], NOW).groups.issues[0]).toMatch(/older pricing/)
  })
  it('a year in two groups is flagged', () => {
    const s = setupSteps(T1, program({ ageGroups: [GROUPS[0], { ...GROUPS[1], birthYears: [2016, 2015] }] }), [], NOW)
    expect(s.groups.issues).toContain('2016 is in both U10 & U11 and U12–U14.')
  })
  it('open now, or past its opening date while still a draft', () => {
    expect(setupSteps(T1, program({ status: 'open' }), [], NOW).open).toMatchObject({ done: true, summary: 'Taking bookings' })
    expect(setupSteps(T1, program({ opensAt: '2026-12-01T00:00:00.000Z' }), [], NOW).open.done).toBe(false)
  })
})

describe('coaches step', () => {
  const all = () => [slot('u10-u11', 'Monday'), slot('u12-u14', 'Tuesday')]
  it('a time is covered by a whole-time coach, or a coach for every group', () => {
    const [a, b] = all()
    expect(coachCoverage([{ ...a, coaches: [3] }, { ...b, groups: [{ id: 'g1', name: 'Group A', coaches: [{ id: 4 }] }, { id: 'g2', name: 'Group B', coaches: [] }] }], GROUPS)).toEqual({ total: 2, covered: 1, missing: ['U12–U14 Tuesday 18:30, Group B: no coach yet.'] })
    expect(coachCoverage([{ ...a, coaches: [] }, { ...b, active: false }], GROUPS)).toEqual({ total: 1, covered: 0, missing: ['U10 & U11 Monday 18:30: no coach yet.'] })
  })
  it('done when every age group has times and every time has a coach', () => {
    const [a, b] = all()
    const s = setupSteps(T1, program({ perWeek: '1' }), [{ ...a, coaches: [3] }, { ...b, coaches: [5] }], NOW)
    expect(s.coaches).toMatchObject({ done: true, summary: '2 of 2 times with coaches', issues: [] })
    const t = setupSteps(T1, program({ perWeek: '1' }), [{ ...a, coaches: [3] }, b], NOW)
    expect(t.coaches).toMatchObject({ done: false, summary: '1 of 2 times with coaches' })
    expect(t.coaches.issues).toEqual(['U12–U14 Tuesday 18:30: no coach yet.'])
    expect(setupSteps(T1, program(), [], NOW).coaches).toMatchObject({ done: false, issues: ['Add the training times first.'] })
    expect(setupSteps(T1, null, [], NOW).coaches.done).toBe(false)
  })
})

describe('announcement wording for age-group terms', () => {
  const U7 = { key: 'u7', label: 'U7', birthYears: [2021, 2020], price1: 20, price2: 17.5 }
  const prog = (over: Record<string, unknown> = {}) => ({ ...program({ ageGroups: [U7, ...GROUPS] }), type: 'academy-term', slug: 'academy-term-1-2027', ...over })
  it('a price range by age group, and less for 2 a week', () => {
    expect(ageGroupPriceLine(prog())).toBe('$20–$25 a session by age group, less for 2 sessions a week')
    expect(ageGroupPriceLine(prog({ perWeek: '1' }))).toBe('$20–$25 a session by age group')
    expect(ageGroupPriceLine(prog({ ageGroups: [GROUPS[0]] }))).toBe('$25 a session, less for 2 sessions a week')
    expect(ageGroupPriceLine(prog({ pricingMode: 'per-term' }))).toBeNull()
  })
  it('a row per age group with its years of birth', () => {
    expect(groupPriceRows(prog())).toEqual([
      ['U7 (born 2020 & 2021)', '$20 a session · 2 a week: $17.50 a session'],
      ['U10 & U11 (born 2016 & 2017)', '$25 a session · 2 a week: $20 a session'],
      ['U12–U14 (born 2013, 2014 & 2015)', '$25 a session · 2 a week: $20 a session'],
    ])
    expect(groupPriceRows(prog({ perWeek: '1' }))[0]).toEqual(['U7 (born 2020 & 2021)', '$20 a session'])
  })
  it('age-group terms book on the card booking page', () => {
    expect(bookPath(prog())).toBe('/academy/book?term=academy-term-1-2027')
    expect(bookPath(prog({ pricingMode: 'per-term' }))).toBe('/programs/academy-term-1-2027')
  })
})
