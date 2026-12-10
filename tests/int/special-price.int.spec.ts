import { describe, expect, it } from 'vitest'
import { feeText, inviteFee, linkUses, priceLinkSms } from '@/tournaments/service'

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

describe('A special price link for one player', () => {
  it('counts as used once a place is taken from it (a withdrawn or declined place frees it again)', () => {
    const list = [{ joinLink: 'abc', status: 'accepted' }, { joinLink: 'abc', status: 'withdrawn' }, { joinLink: null, status: 'paid' }, { joinLink: 'xyz', status: 'paid' }] as never
    expect(linkUses('abc', list)).toBe(1)
    expect(linkUses('abc', [{ joinLink: 'abc', status: 'declined' }] as never)).toBe(0)
  })

  it('the text message is plain characters (one cheap SMS encoding) and has the price and link', () => {
    const sms = priceLinkSms({ first: 'Luca', squad: 'U9 Red', tournament: 'Vic Futsal Cup', when: 'Sat 19 Dec - Sun 20 Dec', fee: '$60.00 (Saturday games only)', replyBy: 'Wed 16 Dec 8pm', url: 'https://www.rowvilleeagles.com.au/tournaments/join/abcdefghijklmnop' })
    expect(sms).toContain('Luca is invited to play for us in U9 Red at Vic Futsal Cup')
    expect(sms).toContain('for $60.00 (Saturday games only)')
    expect(sms).toMatch(/https:\/\/www\.rowvilleeagles\.com\.au\/tournaments\/join\/abcdefghijklmnop$/)
    expect(/^[\x20-\x7E]*$/.test(sms)).toBe(true)
  })
})
