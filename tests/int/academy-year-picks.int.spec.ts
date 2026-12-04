import { describe, expect, it } from 'vitest'
import { termOptions, optionForYear, validChoice, choiceTotal } from '@/academy/terms/booking-options'
import { fallbackChoice, laterCharge, mostSessions, pickChoices, pickCredit, pickWindow, splitAmount, YEAR_PATTERN } from '@/academy/terms/year-picks'
import type { GroupSlot } from '@/academy/terms/age-groups'

const GROUPS = [
  { key: 'u7', label: 'U7', birthYears: [2020, 2021], price1: 20, price2: 17.5 },
  { key: 'u8-u9', label: 'U8 & U9', birthYears: [2019, 2018], price1: 25, price2: 20 },
  { key: 'u10-u11', label: 'U10 & U11', birthYears: [2017, 2016], price1: 25, price2: 20 },
  { key: 'u12-u14', label: 'U12–U14', birthYears: [2015, 2014, 2013], price1: 25, price2: 20 },
]
const BEFORE = new Date('2026-12-01T00:00:00Z')
// Term 1 2027 Mon 25 Jan – Thu 25 Mar; Term 2 Mon 12 Apr – Fri 25 Jun (King’s Birthday Mon 14 Jun); Term 4 Mon 4 Oct – Fri 17 Dec (Cup Tue 2 Nov)
const T1 = { id: 1, title: 'Term 1', startDate: '2027-01-24T13:00:00.000Z', endDate: '2027-03-24T13:00:00.000Z', pricingMode: 'age-groups', ageGroups: GROUPS, perWeek: '1-2' }
const T2 = { id: 2, title: 'Term 2', startDate: '2027-04-11T14:00:00.000Z', endDate: '2027-06-24T14:00:00.000Z', pricingMode: 'age-groups', ageGroups: GROUPS, perWeek: '1', noSessionDates: [{ date: '2027-06-13T14:00:00.000Z', reason: 'King’s Birthday' }] }
const T4 = { id: 4, title: 'Term 4', startDate: '2027-10-03T13:00:00.000Z', endDate: '2027-12-16T13:00:00.000Z', pricingMode: 'age-groups', ageGroups: GROUPS, perWeek: '1-2', noSessionDates: [{ date: '2027-11-01T13:00:00.000Z', reason: 'Melbourne Cup' }] }

let id = 0
const slot = (ageGroup: string, weekday: string, startTime = '17:00', capacity?: number): GroupSlot & { capacity?: number } => ({ id: ++id, ageGroup, weekday, startTime, endTime: '18:15', birthYears: GROUPS.find((g) => g.key === ageGroup)!.birthYears, active: true, capacity })
const ALL4 = ['Monday', 'Tuesday', 'Wednesday', 'Thursday']

describe('full year pattern and pick window', () => {
  it('2 a week in Terms 1 & 4, 1 a week in Terms 2 & 3', () => expect(YEAR_PATTERN).toEqual([2, 1, 1, 2]))
  it('opens 4 weeks before, reminds 2 weeks before, places 1 week before', () => {
    const w = pickWindow(T2)!
    const start = new Date(T2.startDate).getTime()
    expect((start - w.opens.getTime()) / 86_400_000).toBe(28)
    expect((start - w.remind.getTime()) / 86_400_000).toBe(14)
    expect((start - w.auto.getTime()) / 86_400_000).toBe(7)
  })
})

describe('later terms are charged at the most sessions', () => {
  it('Term 2, 1 a week: Mondays lose King’s Birthday, so the most is 11 (Tuesday)', () => {
    expect(mostSessions(T2, 'u10-u11', ALL4, 1)).toEqual({ sessions: 11, days: ['Tuesday'] })
    expect(mostSessions(T2, 'u10-u11', ['Monday'], 1).sessions).toBe(10)
  })
  it('Term 4, 2 a week: Mon & Wed 22 beats Tue & Thu 21 (Cup Day)', () => {
    expect(mostSessions(T4, 'u10-u11', ALL4, 2)).toEqual({ sessions: 22, days: ['Monday', 'Wednesday'] })
  })
  it('not set up yet: Term 1 prices and Mon–Thu', () => {
    const c = laterCharge(T2, [], 2016, 1, GROUPS[2])
    expect(c).toMatchObject({ perWeek: 1, sessions: 11, rate: 25, amount: 275, set: false })
  })
  it('set up: only the group’s own days count (U10 & U11 on Mon & Wed → 11 on Wednesday)', () => {
    const c = laterCharge(T2, [slot('u10-u11', 'Monday'), slot('u10-u11', 'Wednesday')], 2016, 1, GROUPS[2])
    expect(c).toMatchObject({ sessions: 11, days: ['Wednesday'], amount: 275, set: true })
    const u7 = laterCharge(T4, ALL4.map((d) => slot('u7', d)), 2021, 2, GROUPS[0])
    expect(u7).toMatchObject({ sessions: 22, rate: 17.5, amount: 385 })
  })
})

describe('picking days', () => {
  const t2Slots = [...ALL4.map((d) => slot('u8-u9', d)), slot('u10-u11', 'Monday'), slot('u10-u11', 'Wednesday', '18:30', 1), slot('u12-u14', 'Thursday')]
  const opts = termOptions(T2, t2Slots, new Map([[t2Slots[5].id, 1]]), BEFORE)
  it('choices: every open day (1 a week); a full day isn’t offered', () => {
    expect(pickChoices(optionForYear(opts, 2018)!, 1)).toHaveLength(4)
    expect(pickChoices(optionForYear(opts, 2016)!, 1).map((c) => c[0].weekday)).toEqual(['Monday'])
  })
  it('one option → placed without asking (U12–U14 Thursday only)', () => {
    expect(pickChoices(optionForYear(opts, 2014)!, 1)).toHaveLength(1)
  })
  it('no pick: same day as last term, else one of their Term 1 days', () => {
    const g = optionForYear(opts, 2018)!
    expect(fallbackChoice(g, 1, { last: [], term1: [{ weekday: 'Tuesday' }, { weekday: 'Thursday' }] })![0].weekday).toBe('Tuesday')
    expect(fallbackChoice(g, 1, { last: [{ weekday: 'Wednesday' }], term1: [{ weekday: 'Tuesday' }] })![0].weekday).toBe('Wednesday')
    // U10 & U11: Wednesday is full and Friday doesn't run → their other Term 1 day
    expect(fallbackChoice(optionForYear(opts, 2016)!, 1, { last: [], term1: [{ weekday: 'Wednesday' }, { weekday: 'Monday' }] })![0].weekday).toBe('Monday')
    expect(fallbackChoice(optionForYear(opts, 2016)!, 1, { last: [], term1: [{ weekday: 'Wednesday' }] })).toBeNull()
  })
  it('2 a week: their Term 1 pair, or the pair with last term’s day', () => {
    const t4 = termOptions(T4, ALL4.map((d) => slot('u8-u9', d)), new Map(), BEFORE)
    const g = optionForYear(t4, 2019)!
    expect(pickChoices(g, 2)).toHaveLength(2)
    expect(fallbackChoice(g, 2, { last: [{ weekday: 'Monday' }], term1: [{ weekday: 'Tuesday' }, { weekday: 'Thursday' }] })!.map((s) => s.weekday)).toEqual(['Tuesday', 'Thursday'])
    expect(fallbackChoice(g, 2, { last: [{ weekday: 'Wednesday' }], term1: [{ weekday: 'Friday' }] })!.map((s) => s.weekday)).toEqual(['Monday', 'Wednesday'])
  })
  it('the same start time is preferred', () => {
    const two = termOptions(T2, [slot('u8-u9', 'Tuesday', '17:00'), slot('u8-u9', 'Tuesday', '18:30')], new Map(), BEFORE)
    expect(fallbackChoice(optionForYear(two, 2018)!, 1, { last: [{ weekday: 'Tuesday', startTime: '18:30' }], term1: [] })![0].startTime).toBe('18:30')
  })
  it('fewer sessions than charged → credit after the discount', () => {
    expect(pickCredit(11, 10, 25, 10)).toEqual({ sessions: 1, amount: 22.5 })
    expect(pickCredit(11, 11, 25, 10)).toEqual({ sessions: 0, amount: 0 })
  })
  it('amounts split exactly', () => {
    expect(splitAmount(100, 3)).toEqual([33.33, 33.33, 33.34])
    expect(splitAmount(359.1, 2).reduce((a, b) => a + b, 0)).toBeCloseTo(359.1)
  })
})

describe('booking options', () => {
  const slots = [...ALL4.map((d) => slot('u8-u9', d)), slot('u10-u11', 'Monday'), slot('u10-u11', 'Wednesday'), slot('u12-u14', 'Tuesday'), slot('u12-u14', 'Thursday')]
  const opts = termOptions(T1, slots, new Map(), BEFORE)
  it('2 a week only as Mon & Wed or Tue & Thu', () => {
    const g = optionForYear(opts, 2018)!
    const [mon, tue, wed] = g.days.map((d) => d.slots[0].id)
    expect(validChoice(g, [mon, wed]).ok).toBe(true)
    expect(validChoice(g, [mon, tue])).toMatchObject({ ok: false })
  })
  it('a term set to 1 a week doesn’t offer 2', () => {
    const one = termOptions({ ...T1, perWeek: '1' }, slots, new Map(), BEFORE)
    expect(optionForYear(one, 2018)!.twoAWeek).toBe(false)
  })
  it('totals: 2 a week Mon & Wed 18 × $20', () => {
    const g = optionForYear(opts, 2016)!
    expect(choiceTotal(g, g.days.map((d) => d.slots[0]))).toEqual({ perSession: 20, count: 18, total: 360 })
  })
})
