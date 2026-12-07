import { describe, expect, it } from 'vitest'
import { tabOf, teamPath, tournamentPath, TEAM_TABS } from '@/app/(frontend)/management/tournaments/paths'
import { isPast } from '@/app/(frontend)/management/tournaments/data'
import { managementSections } from '@/app/(frontend)/management/items'

describe('Tournament teams navigation', () => {
  it('the Foundation Academy section has Tournament teams and New tournament, and no squads', () => {
    const academy = managementSections.find((s) => s.key === 'academy')!
    const keys = academy.items.map((i) => i.key)
    expect(keys).toContain('tournaments')
    expect(keys).toContain('newtournament')
    expect(keys).not.toContain('squads')
    expect(academy.items.find((i) => i.key === 'tournaments')!.href).toBe('/management/tournaments')
    expect(academy.items.find((i) => i.key === 'newtournament')!.href).toBe('/management/tournaments/new')
    expect(managementSections.flatMap((s) => s.items).some((i) => /squad/i.test(`${i.label} ${i.hint ?? ''}`))).toBe(false)
  })

  it('team links: players is the default tab', () => {
    expect(tournamentPath(4)).toBe('/management/tournaments/4')
    expect(teamPath(4, 9)).toBe('/management/tournaments/4/teams/9')
    expect(teamPath(4, 9, 'invite')).toBe('/management/tournaments/4/teams/9?tab=invite')
    expect(tabOf('settings')).toBe('settings')
    expect(tabOf('nonsense')).toBe('players')
    expect(tabOf(undefined)).toBe('players')
    expect(TEAM_TABS.map((t) => t.label)).toEqual(['Players', 'Invite players', 'Fixtures', 'Team page', 'Settings'])
  })

  it('a tournament is past from the day after it ends', () => {
    const now = new Date('2026-12-10T00:00:00Z')
    expect(isPast({ startDate: '2026-12-06T22:00:00Z', endDate: '2026-12-07T06:00:00Z' }, now)).toBe(true)
    expect(isPast({ startDate: '2026-12-09T22:00:00Z', endDate: null }, now)).toBe(false)
    expect(isPast({ startDate: '2026-12-01T22:00:00Z', endDate: '2026-12-12T06:00:00Z' }, now)).toBe(false)
  })
})
