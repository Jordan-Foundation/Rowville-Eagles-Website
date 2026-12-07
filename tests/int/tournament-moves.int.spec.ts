import { describe, expect, it } from 'vitest'
import { planMove, noChargeNote, isActive } from '@/tournaments/moves'

const inv = (id: number, participant: number, status: string, invoice: number | null = null) => ({ id, participant, status, invoice, playerName: `Kid ${participant}` }) as never

describe('Tournament team moves', () => {
  it('moves fit in the target team’s free places', () => {
    const target = { limit: 3, invites: [inv(1, 10, 'paid'), inv(2, 11, 'accepted')] }
    expect(planMove([inv(5, 20, 'paid')], target)).toEqual({ clear: [] })
    expect(planMove([inv(5, 20, 'paid'), inv(6, 21, 'invited')], target)).toEqual({ error: 'Only 1 place left in that team. Make it bigger in its Settings, or move fewer players.' })
  })

  it('a player already in the target team can’t be moved there; an old invite with no invoice is replaced', () => {
    const target = { limit: 10, invites: [inv(1, 10, 'invited'), inv(2, 11, 'declined'), inv(3, 12, 'withdrawn', 99)] }
    expect(planMove([inv(5, 10, 'paid')], target)).toEqual({ error: 'Kid 10 is already in that team.' })
    expect(planMove([inv(5, 11, 'paid')], target)).toEqual({ clear: [2] })
    expect('error' in planMove([inv(5, 12, 'accepted')], target)).toBe(true)
  })

  it('declined, expired and withdrawn invites don’t hold a place', () => {
    expect(['invited', 'accepted', 'paid'].every((status) => isActive({ status } as never))).toBe(true)
    expect(['declined', 'expired', 'withdrawn'].some((status) => isActive({ status } as never))).toBe(false)
  })

  it('records who decided a player doesn’t pay twice', () => {
    const note = noChargeNote(['U12 Gold'], { firstName: 'Sam', lastName: 'Lee', email: 'x@example.com' }, new Date('2026-12-07T02:00:00Z'))
    expect(note).toBe('No extra charge: already confirmed in U12 Gold. Decided by Sam Lee, 7 Dec 2026.')
  })
})
