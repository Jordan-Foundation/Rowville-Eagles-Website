import { describe, expect, it } from 'vitest'
import { ageGroupForYear, ageGroupsOf, ageGroupWarnings, dayCounts, groupDays, groupQuote, keyFromLabel, lengthLabel, minutesBetween, pairsFor, savingPerSession, slotOverlaps, slotsOfGroup, type GroupSlot } from '@/academy/terms/age-groups'
import { slotSessions } from '@/academy/terms/slots'
import { holidaysBetween, vicHolidays } from '@/academy/vic-holidays'
import { nightRate } from '@/academy/terms/service'
import { cardPrice, priceBreakdown } from '@/lib/format'

// Term 1 2027: Mon 25 Jan – Thu 25 Mar 2027 (Melbourne)
const TERM = { startDate: '2027-01-24T13:00:00.000Z', endDate: '2027-03-24T13:00:00.000Z' }
const BEFORE = new Date('2027-01-01T00:00:00Z')

const GROUPS = [
  { key: 'u7', label: 'U7', birthYears: [2020, 2021], price1: 20, price2: 17.5 },
  { key: 'u8-u9', label: 'U8 & U9', birthYears: [2019, 2018], price1: 25, price2: 20 },
  { key: 'u10-u11', label: 'U10 & U11', birthYears: [2017, 2016], price1: 25, price2: 20 },
  { key: 'u12-u14', label: 'U12–U14', birthYears: [2015, 2014, 2013], price1: 25, price2: 20 },
]
const program = { pricingMode: 'age-groups', ageGroups: GROUPS, pricePerSession: 25, twoNightPricePerSession: 20 }

let id = 0
const slot = (ageGroup: string, weekday: string, startTime: string, endTime: string): GroupSlot => ({ id: ++id, ageGroup, weekday, startTime, endTime, birthYears: GROUPS.find((g) => g.key === ageGroup)!.birthYears, active: true })
const ALL4 = ['Monday', 'Tuesday', 'Wednesday', 'Thursday']
const SLOTS: GroupSlot[] = [
  ...ALL4.map((d) => slot('u7', d, '17:15', '18:15')),
  ...ALL4.map((d) => slot('u8-u9', d, '17:00', '18:15')),
  ...['Monday', 'Wednesday'].map((d) => slot('u10-u11', d, '18:30', '19:45')),
  ...['Tuesday', 'Thursday'].map((d) => slot('u12-u14', d, '18:30', '19:45')),
]
const groups = ageGroupsOf(program, SLOTS)
const g = (year: number) => ageGroupForYear(groups, year)!
const on = (key: string, ...days: string[]) => SLOTS.filter((s) => s.ageGroup === key && days.includes(s.weekday))

describe('Term 1 2027 age groups', () => {
  it('places players by year of birth only', () => {
    expect(g(2021).label).toBe('U7')
    expect(g(2018).label).toBe('U8 & U9')
    expect(g(2016).label).toBe('U10 & U11')
    expect(g(2013).label).toBe('U12–U14')
    expect(ageGroupForYear(groups, 2012)).toBeNull()
    expect(ageGroupForYear(groups, 2022)).toBeNull()
  })

  it('born 2021 → U7: 1 a week $20 × 9 = $180; 2 a week $17.50 × 18 = $315', () => {
    const one = groupQuote(g(2021), on('u7', 'Wednesday'), TERM, BEFORE)
    expect([one.perSession, one.count, one.total]).toEqual([20, 9, 180])
    // Every weekday has 9 sessions with no dates excluded (a pair on any two days = 18)
    const two = groupQuote(g(2021), on('u7', 'Wednesday', 'Thursday'), TERM, BEFORE)
    expect([two.perSession, two.count, two.total]).toEqual([17.5, 18, 315])
  })

  it('born 2016 → U10 & U11: Mon or Wed only, 2 a week is Mon & Wed only; $225 / $360', () => {
    const days = groupDays(slotsOfGroup(SLOTS, g(2016)))
    expect(days).toEqual(['Monday', 'Wednesday'])
    expect(pairsFor(days)).toEqual([['Monday', 'Wednesday']])
    expect(groupQuote(g(2016), on('u10-u11', 'Monday'), TERM, BEFORE).total).toBe(225)
    expect(groupQuote(g(2016), on('u10-u11', 'Monday', 'Wednesday'), TERM, BEFORE).total).toBe(360)
  })

  it('born 2014 → U12–U14: Tue or Thu only; born 2019 → all four days and both pairs', () => {
    const older = groupDays(slotsOfGroup(SLOTS, g(2014)))
    expect(older).toEqual(['Tuesday', 'Thursday'])
    expect(pairsFor(older)).toEqual([['Tuesday', 'Thursday']])
    const u8 = groupDays(slotsOfGroup(SLOTS, g(2019)))
    expect(u8).toEqual(ALL4)
    expect(pairsFor(u8)).toEqual([['Monday', 'Wednesday'], ['Tuesday', 'Thursday']])
  })

  it('days follow the setup: U12–U14 on all four days in a later term needs no code change', () => {
    const later = [...SLOTS.filter((s) => s.ageGroup !== 'u12-u14'), ...ALL4.map((d) => slot('u12-u14', d, '18:30', '19:45'))]
    const days = groupDays(slotsOfGroup(later, g(2014)))
    expect(days).toEqual(ALL4)
    expect(pairsFor(days)).toHaveLength(2)
  })

  it('Labour Day (Mon 8 Mar) as a no-session date → 8 Mondays; Mon & Wed = 17 sessions', () => {
    const term = { ...TERM, noSessionDates: [{ date: '2027-03-07T13:00:00.000Z', reason: 'Labour Day' }] }
    const mon = groupQuote(g(2016), on('u10-u11', 'Monday'), term, BEFORE)
    expect(mon.count).toBe(8)
    expect(mon.total).toBe(200) // drops by one session's price
    expect(dayCounts(on('u10-u11', 'Monday'), term, BEFORE)[0].skipped).toEqual([{ date: '2027-03-08', note: 'No session — Labour Day' }])
    const pair = groupQuote(g(2016), on('u10-u11', 'Monday', 'Wednesday'), term, BEFORE)
    expect(pair.count).toBe(17)
    expect(pair.total).toBe(340)
  })

  it('a no-session date can apply to some age groups only', () => {
    const term = { ...TERM, noSessionDates: [{ date: '2027-03-07T13:00:00.000Z', groups: ['u7'] }] }
    expect(groupQuote(g(2021), on('u7', 'Monday'), term, BEFORE).count).toBe(8)
    expect(groupQuote(g(2018), on('u8-u9', 'Monday'), term, BEFORE).count).toBe(9)
    const s = slotSessions(on('u7', 'Monday')[0], term).find((x) => x.date === '2027-03-08')!
    expect(s).toMatchObject({ cancelled: true, noSession: true })
  })

  it('late joiners pay for the sessions still to come', () => {
    const q = groupQuote(g(2018), on('u8-u9', 'Tuesday'), TERM, new Date('2027-02-10T00:00:00Z'))
    expect(q.all).toBe(9)
    expect(q.count).toBe(6) // 16 Feb … 23 Mar
    expect(q.total).toBe(150)
    expect(q.lateJoin).toBe(true)
  })

  it('lengths, savings and labels', () => {
    expect(lengthLabel(minutesBetween('17:15', '18:15'))).toBe('1 hr')
    expect(lengthLabel(minutesBetween('17:00', '18:15'))).toBe('1 hr 15 min')
    expect(savingPerSession(g(2016))).toBe(5)
    expect(savingPerSession(g(2021))).toBe(2.5)
    expect(keyFromLabel('U8 & U9')).toBe('u8-u9')
    expect(keyFromLabel('U12–U14')).toBe('u12-u14')
  })

  it('checkout uses the slot’s age group price', () => {
    const u7 = on('u7', 'Monday')[0]
    expect(nightRate(program as never, 1, u7).pricePerSession).toBe(20)
    expect(nightRate(program as never, 2, u7).pricePerSession).toBe(17.5)
    expect(nightRate(program as never, 2, on('u8-u9', 'Monday')[0]).pricePerSession).toBe(20)
    // Terms without age-group pricing are unchanged
    expect(nightRate({ pricePerSession: 25, twoNightPricePerSession: 20, price: 0 }, 1, u7).pricePerSession).toBe(25)
  })

  it('program cards show the cheapest age-group price', () => {
    expect(cardPrice({ type: 'academy-term', ...program })).toEqual({ from: true, amount: 17.5, unit: '/ session' })
    expect(priceBreakdown({ type: 'academy-term', ...program })[0]).toEqual({ label: 'U7', price: '$20 / session · 2 a week $17.50' })
  })
})

describe('terms set up before age groups', () => {
  it('groups are worked out from the training times, priced from the program', () => {
    const old = [{ birthYears: [2017, 2016] }, { birthYears: [2016, 2017] }, { birthYears: [2015] }]
    const gs = ageGroupsOf({ pricePerSession: 25, twoNightPricePerSession: 20 }, old)
    expect(gs.map((x) => x.key)).toEqual(['y2015', 'y2017-2016'])
    expect(gs[1]).toMatchObject({ label: '2017s & 2016s', price1: 25, price2: 20 })
  })
})

describe('setup warnings', () => {
  it('a year in two groups, or a gap', () => {
    expect(ageGroupWarnings(GROUPS)).toEqual([])
    expect(ageGroupWarnings([{ label: 'A', birthYears: [2016, 2017] }, { label: 'B', birthYears: [2017] }, { label: 'C', birthYears: [2013] }])).toEqual(['2017 is in both A and B.', 'No age group for players born in 2014.', 'No age group for players born in 2015.'])
  })
  it('overlapping times of different groups at the same venue', () => {
    expect(slotOverlaps(SLOTS)).toHaveLength(ALL4.length * 1) // U7 and U8 & U9 share 5:15–6:15 each day (same venue)
    expect(slotOverlaps(SLOTS.filter((s) => s.ageGroup !== 'u8-u9'))).toEqual([])
  })
})

describe('Victorian public holidays', () => {
  it('Term 1 2027 suggestions: Australia Day Tue 26 Jan and Labour Day Mon 8 Mar', () => {
    expect(holidaysBetween('2027-01-25', '2027-03-25', [1, 2, 3, 4])).toEqual([
      { date: '2027-01-26', name: 'Australia Day' },
      { date: '2027-03-08', name: 'Labour Day' },
    ])
  })
  it('known dates', () => {
    const y27 = Object.fromEntries(vicHolidays(2027).map((h) => [h.name, h.date]))
    expect(y27['Good Friday']).toBe('2027-03-26')
    expect(y27['Easter Monday']).toBe('2027-03-29')
    expect(y27['King’s Birthday']).toBe('2027-06-14')
    expect(y27['Melbourne Cup']).toBe('2027-11-02')
    expect(y27['Christmas Day (additional day)']).toBe('2027-12-27')
    expect(y27['Boxing Day (additional day)']).toBe('2027-12-28')
    const y26 = Object.fromEntries(vicHolidays(2026).map((h) => [h.name, h.date]))
    expect(y26['Labour Day']).toBe('2026-03-09')
    expect(y26['Friday before the AFL Grand Final']).toBe('2026-09-25')
    expect(y26['Boxing Day (additional day)']).toBe('2026-12-28')
    expect(vicHolidays(2028).find((h) => h.name.startsWith('Australia Day'))).toEqual({ date: '2028-01-26', name: 'Australia Day' })
  })
})
