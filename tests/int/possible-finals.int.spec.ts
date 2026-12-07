import { describe, expect, it } from 'vitest'
import { ageTokens, confirmFinal, finalFixture, isGirls, matchSquads, parseFinalsSheet, withFinals, type FinalsSheet } from '@/fixtures/finals'
import { cleanFixture, mergeFixtures, place } from '@/fixtures/parse'
import { fixtureEvents, type FixtureRow } from '@/fixtures/calendar'

const xlDate = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))
const xlTime = (h: number, mi: number) => new Date(Date.UTC(1899, 11, 30, h, mi))
const day = xlDate(2026, 12, 13)

// Laid out like a real finals sheet: one row per game, all age groups together
const sheet = [
  ['Time', 'Team', 'Game', 'Matchup', 'Venue', 'Court', 'Date'],
  [xlTime(10, 30), 'U7 (both teams)', '3rd v 4th', '3rd Group A v 4th Group A', 'Parkville Stadium', 2, day],
  [xlTime(12, 45), 'U9', 'Semi 1', '1st v 4th', 'City Stadium', 3, day],
  [xlTime(12, 45), 'U9', 'Semi 2', '2nd v 3rd', 'City Stadium', 4, day],
  [xlTime(13, 45), 'U13/14', 'Final', '1st v 2nd', 'Parkville Stadium', 2, day],
  [xlTime(14, 45), 'U9', 'Final', 'Semi winners', 'Parkville Stadium', 1, day],
  [xlTime(16, 45), 'U14/15 Girls', 'Final', '1st v 2nd', 'Parkville Stadium', 2, day],
  [xlTime(17, 0), '', 'Presentation', '', 'Parkville Stadium', '', day],
]
const squads = [
  { id: 1, name: 'U7 Team A' }, { id: 2, name: 'U7 Team B' }, { id: 3, name: 'U9' },
  { id: 4, name: 'U13/14 Futsal' }, { id: 5, name: 'U14/15 Girls' }, { id: 6, name: 'Under 15s', birthYears: [2011] },
]

describe('Reading a finals sheet', () => {
  it('reads every game with its age group, Melbourne time and court', () => {
    const s = parseFinalsSheet(sheet, { now: new Date('2026-12-12') }) as FinalsSheet
    expect(s.labels).toEqual(['U7 (both teams)', 'U9', 'U13/14', 'U14/15 Girls'])
    expect(s.rows).toHaveLength(7) // the Presentation row carries on the age group above (merged cells)
    expect(s.rows[0]).toEqual({ line: 2, label: 'U7 (both teams)', game: '3rd v 4th', matchup: '3rd Group A v 4th Group A', startsAt: '2026-12-12T23:30:00.000Z', venue: 'Parkville Stadium · Court 2' })
    expect(s.rows[5].startsAt).toBe('2026-12-13T05:45:00.000Z')
  })

  it('uses the tournament’s last day when there is no date column; needs Team and Time headings', () => {
    const s = parseFinalsSheet([['Age group', 'Stage', 'Time'], ['U9', 'Final', '2:45pm']], { date: '2027-03-21' }) as FinalsSheet
    expect(s.rows[0]).toMatchObject({ label: 'U9', game: 'Final', startsAt: '2027-03-21T03:45:00.000Z' })
    expect(parseFinalsSheet([['Time', 'Opponent'], ['9:00', 'X']])).toHaveProperty('error')
    expect((parseFinalsSheet([['Team', 'Time'], ['U9', '2:45pm']]) as FinalsSheet).problems).toEqual([{ line: 2, reason: 'No date (U9)' }])
  })

  it('a court number becomes “Court 2”', () => {
    expect(place('Court', 2)).toBe('Court 2')
    expect(place('Venue', 'Parkville')).toBe('Parkville')
    expect(place('Field', '3B')).toBe('Field 3B')
  })
})

describe('Matching finals to our teams', () => {
  it('reads age groups out of labels', () => {
    expect(ageTokens('U13/14')).toEqual([13, 14])
    expect(ageTokens('U7 (both teams)')).toEqual([7])
    expect(ageTokens('Under 9s')).toEqual([9])
    expect(ageTokens('U14/U15 Girls')).toEqual([14, 15])
    expect(ageTokens('Open')).toEqual([])
    expect(isGirls('U14/15 Girls')).toBe(true)
    expect(isGirls('U13/14')).toBe(false)
  })

  it('both U7 teams; girls’ finals only to the girls’ team; exact age groups first; years of birth as a fallback', () => {
    expect(matchSquads('U7 (both teams)', squads, 2026)).toEqual([1, 2])
    expect(matchSquads('U9', squads, 2026)).toEqual([3])
    expect(matchSquads('U13/14', squads, 2026)).toEqual([4])
    expect(matchSquads('U14/15 Girls', squads, 2026)).toEqual([5])
    expect(matchSquads('U15', [{ id: 9, name: 'Blue', birthYears: [2011] }], 2026)).toEqual([9])
    expect(matchSquads('U11', squads, 2026)).toEqual([])
    expect(matchSquads('Open', squads, 2026)).toEqual([])
  })
})

describe('Possible finals on a team', () => {
  const s = parseFinalsSheet(sheet, { now: new Date('2026-12-12') }) as FinalsSheet
  const u9 = s.rows.filter((r) => r.label === 'U9').map(finalFixture)

  it('a final is saved as possible, with the matchup standing in for the opponent', () => {
    expect(u9[0]).toEqual({ startsAt: '2026-12-13T01:45:00.000Z', opponent: '1st v 4th', round: 'Semi 1', venue: 'City Stadium · Court 3', possible: true })
    expect(cleanFixture(u9[0])).toMatchObject({ possible: true })
    expect(cleanFixture({ ...u9[0], possible: 'yes' })).not.toHaveProperty('possible')
  })

  it('uploading again replaces the old possible finals but keeps confirmed games', () => {
    const group = { id: 'g1', startsAt: '2026-12-12T00:00:00.000Z', opponent: 'Lions', possible: null }
    const first = withFinals([group], u9)
    expect(first).toMatchObject({ added: 3, replaced: 0 })
    const confirmed = confirmFinal(first.fixtures.map((f, i) => ({ ...f, id: `f${i}` })), 'f1', 'Eagles Academy')
    // the other semi at the same time goes; the confirmed one is a normal game
    expect(confirmed.map((f) => [f.opponent, Boolean(f.possible)])).toEqual([['Lions', false], ['Eagles Academy', false], ['Semi winners', true]])
    const again = withFinals(confirmed, u9)
    expect(again.replaced).toBe(1)
    expect(again.added).toBe(1) // only the final: both semis clash with the confirmed semi
    expect(again.fixtures.map((f) => f.opponent)).toEqual(['Lions', 'Eagles Academy', 'Semi winners'])
  })

  it('“We’re in” without an opponent keeps the matchup', () => {
    const list = u9.map((f, i) => ({ ...f, id: `f${i}` }))
    expect(confirmFinal(list, 'f2', '  ').find((f) => f.id === 'f2')).toMatchObject({ opponent: 'Semi winners', possible: false })
    expect(confirmFinal(list, 'nope')).toBe(list)
  })

  it('a normal fixtures upload with a game at that time replaces the possible final', () => {
    const r = mergeFixtures([{ ...u9[2], id: 'x' }], [{ startsAt: u9[2].startsAt, opponent: 'Eagles Academy', round: 'Final' }])
    expect(r.fixtures).toHaveLength(1)
    expect(r.fixtures[0]).toMatchObject({ opponent: 'Eagles Academy' })
    expect(r.fixtures[0].possible).toBeFalsy()
  })

  it('calendars show “(Possible)” and say it depends on qualifying', () => {
    const row = (possible: boolean): FixtureRow => ({ key: '1-a', team: { id: 1, name: 'U9', slug: 'u9', event: 'Vic Futsal Cup', type: 'tournament' }, startsAt: u9[2].startsAt, opponent: 'Semi winners', round: 'Final', possible })
    const [e] = fixtureEvents([row(true)], 'https://x.test')
    expect(e.title).toMatch(/^\(Possible\) .*: Final – Semi winners$/)
    expect(e.description).toMatch(/only played if the team qualifies/)
    expect(fixtureEvents([row(false)], 'https://x.test')[0].title).not.toMatch(/Possible/)
  })
})
