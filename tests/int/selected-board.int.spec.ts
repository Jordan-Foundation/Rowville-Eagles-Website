import { describe, expect, it } from 'vitest'
import { girlsOnlyBlocks, isGirl, isPaid } from '@/selections/flow'
import { canRemind, REMIND_GAP_HOURS } from '@/selections/payment'

const now = new Date('2026-12-07T03:00:00Z')
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()

describe('Selected board: paid, girls and boys', () => {
  it('paid = registration completed', () => {
    expect(isPaid({ status: 'registered' })).toBe(true)
    expect(isPaid({ status: 'offered' })).toBe(false)
    expect(isPaid({ status: 'selected' })).toBe(false)
  })

  it('a girl from the trial form, else the player record', () => {
    expect(isGirl({ player: { gender: 'female' } })).toBe(true)
    expect(isGirl({ player: { gender: 'male' } })).toBe(false)
    expect(isGirl({ player: { gender: null }, participant: { gender: 'female' } })).toBe(true)
    expect(isGirl({ player: {}, participant: 12 })).toBe(false)
  })

  it('girls-only teams take girls only; girls can go in any team', () => {
    expect(girlsOnlyBlocks({ girlsOnly: true }, false)).toBe(true)
    expect(girlsOnlyBlocks({ girlsOnly: true }, true)).toBe(false)
    expect(girlsOnlyBlocks({ girlsOnly: false }, true)).toBe(false)
    expect(girlsOnlyBlocks({ girlsOnly: null }, false)).toBe(false)
    expect(girlsOnlyBlocks(null, false)).toBe(false)
  })
})

describe('Selected board: payment reminders', () => {
  const base = { status: 'offered' as const, outcomeQueued: null, heldForReview: null, remindedAt: null }
  it('only unpaid players whose offer has gone out', () => {
    expect(canRemind(base, now)).toBe(true)
    expect(canRemind({ ...base, status: 'selected' }, now)).toBe(true)
    expect(canRemind({ ...base, status: 'registered' }, now)).toBe(false)
    expect(canRemind({ ...base, status: 'released' }, now)).toBe(false)
    expect(canRemind({ ...base, outcomeQueued: 'successful' }, now)).toBe(false)
    expect(canRemind({ ...base, heldForReview: true }, now)).toBe(false)
  })
  it(`at most one reminder every ${REMIND_GAP_HOURS} hours`, () => {
    expect(canRemind({ ...base, remindedAt: hoursAgo(1) }, now)).toBe(false)
    expect(canRemind({ ...base, remindedAt: hoursAgo(REMIND_GAP_HOURS - 0.1) }, now)).toBe(false)
    expect(canRemind({ ...base, remindedAt: hoursAgo(REMIND_GAP_HOURS) }, now)).toBe(true)
  })
})
