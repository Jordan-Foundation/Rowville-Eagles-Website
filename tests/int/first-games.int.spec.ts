import { describe, expect, it } from 'vitest'
import { confirmedFamilies, firstGames, firstGamesSms, gameLine } from '@/tournaments/first-games'

// Melbourne summer (AEDT, UTC+11): 9:00am on Sat 19 Dec 2026 = 2026-12-18T22:00Z
const g = (iso: string, opponent: string, o: { venue?: string; round?: string; possible?: boolean } = {}) => ({ startsAt: iso, opponent, venue: o.venue ?? null, round: o.round ?? null, possible: o.possible ?? null })
const fixtures = [
  g('2026-12-19T22:00:00.000Z', 'Day Two FC', { venue: 'Court 1' }), // Sun 9am
  g('2026-12-18T23:30:00.000Z', 'Bulleen Lions', { venue: 'Court 2', round: 'Pool A' }), // Sat 10:30am
  g('2026-12-18T22:00:00.000Z', 'Eastern Lions', { venue: 'Court 1', round: 'Pool A' }), // Sat 9am
  g('2026-12-19T03:00:00.000Z', 'Final', { possible: true }), // Sat 2pm, only if we qualify
]

describe('First games to send to families', () => {
  it('the first Melbourne day of games, in time order, possible finals left out', () => {
    const fg = firstGames(fixtures, new Date('2026-12-11T00:00:00Z'))!
    expect(fg.day).toBe('2026-12-19')
    expect(fg.label).toBe('Saturday 19 December')
    expect(fg.games.map((x) => x.opponent)).toEqual(['Eastern Lions', 'Bulleen Lions'])
  })

  it('on the morning of day one it still sends day one; once day one is over it moves to day two', () => {
    expect(firstGames(fixtures, new Date('2026-12-18T23:00:00Z'))!.day).toBe('2026-12-19') // Sat 10am
    expect(firstGames(fixtures, new Date('2026-12-19T09:00:00Z'))!.day).toBe('2026-12-20') // Sat 8pm
  })

  it('no games (or only possible finals) → nothing to send', () => {
    expect(firstGames([])).toBe(null)
    expect(firstGames(null)).toBe(null)
    expect(firstGames([g('2026-12-19T03:00:00.000Z', 'Final', { possible: true })], new Date('2026-12-11T00:00:00Z'))).toBe(null)
  })

  it('game lines and the text message (plain characters, with the arrival time and link)', () => {
    expect(gameLine(fixtures[2])).toBe('9am vs Eastern Lions · Court 1 (Pool A)')
    const fg = firstGames(fixtures, new Date('2026-12-11T00:00:00Z'))!
    const sms = firstGamesSms({ team: 'U11 RFA Red', day: fg.short, games: fg.games, arrive: 'Arrive 8:15am for a 9am first game', url: 'https://www.rowvilleeagles.com.au/teams/u11-rfa-red' })
    expect(sms).toBe('Foundation Academy: U11 RFA Red first games Sat 19 Dec: 9am vs Eastern Lions - Court 1 (Pool A); 10:30am vs Bulleen Lions - Court 2 (Pool A). Arrive 8:15am for a 9am first game. All fixtures and updates: https://www.rowvilleeagles.com.au/teams/u11-rfa-red')
    expect(/^[\x20-\x7E]*$/.test(sms)).toBe(true)
  })

  it('goes to confirmed (paid) families only, one entry per family with all their players', () => {
    const fam = confirmedFamilies([
      { status: 'paid', account: 1, playerName: 'Luca Martino' },
      { status: 'paid', account: 1, playerName: 'Gia Martino' },
      { status: 'accepted', account: 2, playerName: 'Noah Okay' },
      { status: 'paid', account: { id: 3 } as never, playerName: 'Mia Rossi' },
      { status: 'declined', account: 4, playerName: 'Zac Bad' },
    ])
    expect([...fam.entries()]).toEqual([[1, ['Luca', 'Gia']], [3, ['Mia']]])
  })
})
