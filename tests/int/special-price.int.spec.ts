import { describe, expect, it } from 'vitest'
import { feeText, inviteFee } from '@/tournaments/service'

const t = { fee: 120 }

describe('Special price for a tournament invite (players coming only some days)', () => {
  it('no special price: the tournament fee', () => {
    expect(inviteFee(t, {})).toBe(120)
    expect(inviteFee(t, { price: null, priceNote: null })).toBe(120)
    expect(feeText(t, {})).toBe('$120.00')
    expect(feeText({ fee: null })).toBe('No fee')
  })

  it('a special price replaces the fee, and the family sees what it covers', () => {
    expect(inviteFee(t, { price: 60, priceNote: 'Saturday games only' })).toBe(60)
    expect(feeText(t, { price: 60, priceNote: 'Saturday games only' })).toBe('$60.00 (Saturday games only)')
    expect(feeText(t, { price: 75.5 })).toBe('$75.50')
  })

  it('a special price of $0 means no fee (even when the tournament has one)', () => {
    expect(inviteFee(t, { price: 0 })).toBe(0)
    expect(feeText(t, { price: 0, priceNote: 'Helping on the bench' })).toBe('No fee (Helping on the bench)')
  })

  it('a note without a special price is ignored', () => {
    expect(feeText(t, { price: null, priceNote: 'Saturday games only' })).toBe('$120.00')
  })
})
