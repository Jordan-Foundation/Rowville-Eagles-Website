import { describe, expect, it } from 'vitest'
import { carryGroups, groupSessionRange, setupSteps, suggestedNoSessionDates, totalRange } from '@/academy/terms/term-setup'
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
