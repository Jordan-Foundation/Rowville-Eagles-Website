import { describe, expect, it } from 'vitest'
import { cleanFixture, fixturesFrom, guessOurTeam, mergeFixtures, parseFixtureSheet, readDate, readTime, type ParsedSheet } from '@/fixtures/parse'

const ref = new Date('2026-12-07T00:00:00Z')
const xlDate = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h, mi)) // how ExcelJS gives a date cell
const xlTime = (h: number, mi: number) => new Date(Date.UTC(1899, 11, 30, h, mi))

describe('Reading fixture dates and times', () => {
  it('dates: Excel cells, serial numbers and Australian day-first text', () => {
    expect(readDate(xlDate(2027, 3, 20), ref)).toBe('2027-03-20')
    expect(readDate(46466, ref)).toBe('2027-03-20')
    expect(readDate('20/03/2027', ref)).toBe('2027-03-20')
    expect(readDate('20/3/27', ref)).toBe('2027-03-20')
    expect(readDate('2027-03-20', ref)).toBe('2027-03-20')
    expect(readDate('Sat 20 Mar', ref)).toBe('2027-03-20')
    expect(readDate('Saturday 20th March 2027', ref)).toBe('2027-03-20')
    expect(readDate('March 20, 2027', ref)).toBe('2027-03-20')
    expect(readDate('20 Mar 2027 9.30am', ref)).toBe('2027-03-20')
    expect(readDate('Sat 12 Dec', ref)).toBe('2026-12-12')
    expect(readDate('31/02/2027', ref)).toBe(null)
    expect(readDate('TBC', ref)).toBe(null)
    expect(readDate(xlTime(9, 30), ref)).toBe(null)
  })

  it('times: Excel cells, fractions and text', () => {
    expect(readTime(xlTime(9, 30))).toBe('09:30')
    expect(readTime(xlDate(2027, 3, 20, 14, 5))).toBe('14:05')
    expect(readTime(xlDate(2027, 3, 20))).toBe(null)
    expect(readTime(0.395833333)).toBe('09:30')
    expect(readTime('9:30am')).toBe('09:30')
    expect(readTime('9.30 pm')).toBe('21:30')
    expect(readTime('12pm')).toBe('12:00')
    expect(readTime('13:00')).toBe('13:00')
    expect(readTime('Sat 20/03/2027 8:15 AM')).toBe('08:15')
    expect(readTime('20/03/2027')).toBe(null)
    expect(readTime('Court 3')).toBe(null)
  })
})

describe('Reading a fixtures sheet', () => {
  it('a team’s list under a title row: venue and court combined, Date beats Day', () => {
    const rows = [
      ['Rowville Cup 2027 — U11 Team A'],
      [],
      ['Day', 'Date', 'Time', 'Opponent', 'Venue', 'Court', 'Round'],
      ['Saturday', xlDate(2027, 3, 20), xlTime(9, 0), 'Knox City', 'State Netball Centre', 'Court 3', 'Pool A'],
      ['Saturday', xlDate(2027, 3, 20), xlTime(11, 30), 'Doncaster', 'State Netball Centre', 'Court 1', 'Pool A'],
      ['Sunday', 'TBC', '', 'Semi final', '', '', ''],
      [],
    ]
    const s = parseFixtureSheet(rows, { now: ref }) as ParsedSheet
    expect(s.kind).toBe('list')
    expect(s.rows).toHaveLength(2)
    expect(s.rows[0]).toMatchObject({ line: 4, startsAt: '2027-03-19T22:00:00.000Z', opponent: 'Knox City', venue: 'State Netball Centre · Court 3', round: 'Pool A' })
    expect(s.problems).toEqual([{ line: 6, reason: 'No date I can read (“TBC”)' }])
    expect(fixturesFrom(s)).toHaveLength(2)
  })

  it('a whole draw (Home / Away): pick our team and the other side is the opponent', () => {
    const rows = [
      ['Date', 'Time', 'Home', 'Away', 'Field', 'Score'],
      ['Sat 20 Mar', '9:00am', 'Rowville Foundation U11 A', 'Knox City', 'Field 1', ''],
      ['Sat 20 Mar', '10:00am', 'Doncaster', 'Bayside', 'Field 2', ''],
      ['Sat 20 Mar', '11:00am', 'Bayside', 'Rowville Foundation U11 A', 'Field 2', '1-2'],
      ['Sun 21 Mar', '', 'Rowville Foundation U11 A', 'Doncaster', 'Field 1', ''],
    ]
    const s = parseFixtureSheet(rows, { now: ref }) as ParsedSheet
    expect(s.kind).toBe('draw')
    expect(s.teams).toEqual(['Bayside', 'Doncaster', 'Knox City', 'Rowville Foundation U11 A'])
    expect(s.problems).toEqual([{ line: 5, reason: 'No start time' }])
    const ours = guessOurTeam(s.teams, ['U11 Team A'])
    expect(ours).toBe('Rowville Foundation U11 A')
    const f = fixturesFrom(s, ours)
    expect(f.map((x) => x.opponent)).toEqual(['Knox City', 'Bayside'])
    expect(f[1]).toMatchObject({ venue: 'Field 2', result: '1-2', startsAt: '2027-03-20T00:00:00.000Z' })
    expect(fixturesFrom(s, null)).toEqual([])
  })

  it('no headings → a clear message', () => {
    expect(parseFixtureSheet([['Name', 'Email'], ['A', 'b']])).toEqual({ error: 'Couldn’t find the headings. The sheet needs a Date (or Time) column and an Opponent column, or Home and Away columns.' })
  })
})

describe('Saving imported fixtures', () => {
  const old = [
    { id: 'a', startsAt: '2027-03-19T22:00:00.000Z', opponent: 'Knox City', venue: null, result: 'W 2-0' },
    { id: 'b', startsAt: '2027-03-20T02:00:00.000Z', opponent: 'Old Opponent', venue: null, result: null },
  ]
  const incoming = [
    { startsAt: '2027-03-19T22:00:00.000Z', opponent: 'knox city', venue: 'Court 3', result: null },
    { startsAt: '2027-03-20T00:30:00.000Z', opponent: 'Doncaster', venue: 'Court 1', result: null },
  ]
  it('the same game is updated (result kept), new games added, others kept', () => {
    const r = mergeFixtures(old, incoming)
    expect([r.added, r.updated, r.removed]).toEqual([1, 1, 0])
    expect(r.fixtures.map((f) => f.opponent)).toEqual(['knox city', 'Doncaster', 'Old Opponent'])
    expect(r.fixtures[0]).toMatchObject({ id: 'a', venue: 'Court 3', result: 'W 2-0' })
  })
  it('replace: games not in the file are removed', () => {
    const r = mergeFixtures(old, incoming, { replace: true })
    expect(r.removed).toBe(1)
    expect(r.fixtures.map((f) => f.opponent)).toEqual(['knox city', 'Doncaster'])
  })
  it('posted rows are checked', () => {
    expect(cleanFixture({ startsAt: 'nope', opponent: 'X' })).toBe(null)
    expect(cleanFixture({ startsAt: '2027-03-20T00:30:00.000Z', opponent: '  ' })).toBe(null)
    expect(cleanFixture({ startsAt: '2027-03-20T00:30:00.000Z', opponent: 'X', endsAt: '2027-03-20T00:00:00.000Z', venue: '' })).toEqual({ startsAt: '2027-03-20T00:30:00.000Z', opponent: 'X', endsAt: null, venue: null, round: null, result: null })
  })
})

describe('Fixture calendars', async () => {
  const { fixtureEvents, fixtureRows, seesFoundation, calendarFeeds } = await import('@/fixtures/calendar')
  const team = (id: number, type: 'tournament' | 'rowville', fixtures: object[]) => ({ id, name: `T${id}`, slug: `t${id}`, event: type === 'tournament' ? 'Rowville Cup' : null, type, fixtures }) as never
  const teams = [
    team(1, 'tournament', [{ id: 'x', startsAt: '2027-03-20T00:00:00.000Z', opponent: 'Knox', venue: 'Court 3', round: 'Pool A' }, { id: 'old', startsAt: '2026-01-01T00:00:00.000Z', opponent: 'Old' }]),
    team(2, 'rowville', [{ id: 'y', startsAt: '2027-03-19T23:00:00.000Z', opponent: 'Bayside', result: 'W 2-1', endsAt: '2027-03-20T00:15:00.000Z' }]),
  ]
  it('rows from every team, in start order, from a date', () => {
    const rows = fixtureRows(teams, { from: new Date('2027-01-01T00:00:00Z') })
    expect(rows.map((r) => r.opponent)).toEqual(['Bayside', 'Knox'])
  })
  it('events: tournament name in the title, an hour for a tournament game, the finish time when given', () => {
    const ev = fixtureEvents(fixtureRows(teams, { from: new Date('2027-01-01T00:00:00Z') }), 'https://x.test')
    expect(ev[1]).toMatchObject({ title: 'Rowville Cup – T1 vs Knox (Pool A)', end: '2027-03-20T01:00:00.000Z', location: 'Court 3', url: 'https://x.test/teams/t1#fixtures' })
    expect(ev[0]).toMatchObject({ title: 'T2 vs Bayside', end: '2027-03-20T00:15:00.000Z', description: 'Result: W 2-1' })
    expect(new Set(ev.map((e) => e.uid)).size).toBe(2)
  })
  it('only coaches and Management get the all-Foundation calendar; links are per person', () => {
    expect(seesFoundation({ roles: ['parent'] } as never)).toBe(false)
    expect(seesFoundation({ roles: ['coach'] } as never)).toBe(true)
    expect(calendarFeeds('https://x.test', 'abc')).toEqual({ mine: 'https://x.test/calendar/teams/abc.ics', foundation: 'https://x.test/calendar/foundation/abc.ics' })
  })
})

describe('Tournament system exports (.xls)', () => {
  it('reads an old-style Excel “Games” export where the Time column holds the day and time', async () => {
    const XLSX = await import('xlsx')
    const { readSheet } = await import('@/selections/read-sheet')
    const ws = XLSX.utils.aoa_to_sheet([
      ['Home team', 'Away team', 'Result', 'Time', 'Venue', 'Matchnr', 'Group', 'Round'],
      ['Lions Academy', 'Foundation Futsal', '', 'Saturday 12/12 13:30', 'Sports Centre 2', '1001', 'U13/14 Grp A', ''],
      ['Foundation Futsal', 'Eagles Academy', '2-1', 'Saturday 12/12 17:15', 'Sports Centre 1', '1002', 'U13/14 Grp A', ''],
      ['Lions Academy', 'Eagles Academy', '', 'Sunday 13/12 09:00', 'Sports Centre 1', '1003', 'U13/14 Grp A', ''],
    ])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Games')
    const data = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }) as Buffer
    const rows = await readSheet({ name: 'games.xls', data }, { keepLines: true })
    const s = parseFixtureSheet(rows, { now: new Date('2026-12-11T22:00:00Z') }) as ParsedSheet
    expect(s.kind).toBe('draw')
    expect(s.problems).toEqual([])
    const ours = guessOurTeam(s.teams, ['U13/14 Futsal'])
    expect(ours).toBe('Foundation Futsal')
    expect(fixturesFrom(s, ours)).toEqual([
      { startsAt: '2026-12-12T02:30:00.000Z', endsAt: null, opponent: 'Lions Academy', venue: 'Sports Centre 2', round: 'U13/14 Grp A', result: null },
      { startsAt: '2026-12-12T06:15:00.000Z', endsAt: null, opponent: 'Eagles Academy', venue: 'Sports Centre 1', round: 'U13/14 Grp A', result: '2-1' },
    ])
  })

  it('a year-less date is the one at or after the tournament', () => {
    expect(readDate('Saturday 12/12', new Date('2026-12-11T22:00:00Z'))).toBe('2026-12-12')
    expect(readDate('Saturday 2/1', new Date('2026-12-11T22:00:00Z'))).toBe('2027-01-02')
  })
})
