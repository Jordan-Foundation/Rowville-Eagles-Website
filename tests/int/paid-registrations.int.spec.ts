import { describe, expect, it } from 'vitest'
import { csvRow, filterRows, type PaidRow } from '@/registrations/paid'

const row = (o: Partial<PaidRow>): PaidRow => ({ key: Math.random().toString(), kind: 'eagles', player: 'Ava Lee', born: 2016, ageGroup: '2016s', what: 'Rowville Eagles 2027 registration', team: 'U11 Gold', season: 2027, parent: 'Kim Lee', email: 'kim@example.com', phone: '0412', paidAt: '2026-12-01T00:00:00Z', amount: 220, how: 'Card', ...o })

describe('paid registrations', () => {
  const rows = [row({}), row({ player: 'Ben Ng', team: 'U11 Blue', email: 'ng@example.com', parent: 'Sam Ng' }), row({ player: 'Cal Old', season: 2026 })]
  it('filters by season, team and search (player, parent or email)', () => {
    expect(filterRows(rows, { season: 2027 }).map((r) => r.player)).toEqual(['Ben Ng', 'Ava Lee'])
    expect(filterRows(rows, { season: null }).length).toBe(3)
    expect(filterRows(rows, { team: 'U11 Gold', season: 2027 }).map((r) => r.player)).toEqual(['Ava Lee'])
    expect(filterRows(rows, { q: 'sam' }).map((r) => r.player)).toEqual(['Ben Ng'])
    expect(filterRows(rows, { q: 'NG@EXAMPLE' }).length).toBe(1)
  })
  it('sorted by registration, team, then player', () => {
    expect(filterRows(rows, {}).map((r) => r.player)).toEqual(['Ben Ng', 'Ava Lee', 'Cal Old'])
  })
  it('CSV row: date only, blanks for unknowns', () => {
    expect(csvRow(row({ paidAt: null, amount: null, born: null }))).toEqual(['Ava Lee', '', '2016s', 'Rowville Eagles 2027 registration', 'U11 Gold', 'Kim Lee', 'kim@example.com', '0412', '', '', 'Card'])
    expect(csvRow(row({}))[8]).toBe('2026-12-01')
  })
})
