import { describe, expect, it } from 'vitest'
import { addMonths, afterFailure, chargeDue, planAllowed, planSchedule, planStatus, planTotals, shiftUnpaid, splitAmounts } from '@/finance/assist/plan-rules'

const mel = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00+11:00`)

describe('payment plan schedule', () => {
  it('monthly: 3 payments — today, +1 month, +2 months', () => {
    const s = planSchedule(300, 'monthly', mel('2027-01-15', '14:30'))
    expect(s.map((i) => [i.dueYmd, i.amount])).toEqual([['2027-01-15', 100], ['2027-02-15', 100], ['2027-03-15', 100]])
    expect(s[0].dueAt).toBe(mel('2027-01-15', '14:30').toISOString()) // the first charge is today, now
  })
  it('fortnightly: 6 payments — today, then every 2 weeks (last one 10 weeks later)', () => {
    const s = planSchedule(300, 'fortnightly', mel('2027-01-15', '14:30'))
    expect(s.map((i) => i.dueYmd)).toEqual(['2027-01-15', '2027-01-29', '2027-02-12', '2027-02-26', '2027-03-12', '2027-03-26'])
    expect(s.every((i) => i.amount === 50)).toBe(true)
  })
  it('rounding goes on the final instalment', () => {
    expect(splitAmounts(250, 3)).toEqual([83.33, 83.33, 83.34])
    expect(splitAmounts(220, 6)).toEqual([36.66, 36.66, 36.66, 36.66, 36.66, 36.7])
    expect(splitAmounts(220, 6).reduce((a, b) => a + b, 0)).toBeCloseTo(220, 5)
  })
  it('month ends: 31 January + 1 month = 28 February', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-11-30', 2)).toBe('2028-01-30')
  })
  it('later payments are charged at 9am Melbourne time', () => {
    const s = planSchedule(300, 'monthly', mel('2027-01-15', '14:30'))
    expect(s[1].dueAt).toBe(mel('2027-02-15', '09:00').toISOString())
  })
  it('counts come from the settings', () => {
    expect(planSchedule(400, 'monthly', mel('2027-01-15', '10:00'), { monthlyCount: 4, fortnightlyCount: 8, planMonths: 4 })).toHaveLength(4)
  })
  it('available for any amount where each payment is at least 50c', () => {
    expect(planAllowed(220, 'fortnightly')).toBe(true)
    expect(planAllowed(2, 'fortnightly')).toBe(false)
  })
})

describe('charging and failures', () => {
  const now = mel('2027-02-15', '10:07')
  it('charges scheduled payments once due, and failed ones when their retry comes round', () => {
    expect(chargeDue({ status: 'scheduled', dueAt: mel('2027-02-15', '09:00').toISOString() }, now)).toBe(true)
    expect(chargeDue({ status: 'scheduled', dueAt: mel('2027-03-15', '09:00').toISOString() }, now)).toBe(false)
    expect(chargeDue({ status: 'failed', dueAt: 'x', nextAttemptAt: mel('2027-02-15', '10:00').toISOString() }, now)).toBe(true)
    expect(chargeDue({ status: 'paid', dueAt: mel('2027-01-15', '09:00').toISOString() }, now)).toBe(false)
    expect(chargeDue({ status: 'overdue', dueAt: mel('2027-01-15', '09:00').toISOString() }, now)).toBe(false)
  })
  it('retried twice, 2 days apart; the third failure makes it overdue', () => {
    expect(afterFailure(0, now)).toEqual({ status: 'failed', attempts: 1, nextAttemptAt: mel('2027-02-17', '10:07').toISOString() })
    expect(afterFailure(1, now).status).toBe('failed')
    expect(afterFailure(2, now)).toEqual({ status: 'overdue', attempts: 3, nextAttemptAt: null })
  })
  it('plan status and totals', () => {
    const paid = { status: 'paid' as const, amount: 83.33 }
    expect(planStatus([paid, { status: 'scheduled' }])).toBe('active')
    expect(planStatus([paid, { status: 'overdue' }])).toBe('overdue')
    expect(planStatus([paid, paid])).toBe('completed')
    expect(planStatus([paid, { status: 'scheduled' }], 'paused')).toBe('paused')
    expect(planTotals([paid, { status: 'scheduled', amount: 83.33 }, { status: 'scheduled', amount: 83.34 }])).toEqual({ total: 250, paid: 83.33, remaining: 166.67 })
  })
  it('moving the schedule shifts only unpaid payments', () => {
    const r = shiftUnpaid([{ status: 'paid', dueAt: '2027-01-15T00:00:00.000Z' }, { status: 'scheduled', dueAt: '2027-02-15T00:00:00.000Z' }], 7)
    expect(r.map((x) => x.dueAt)).toEqual(['2027-01-15T00:00:00.000Z', '2027-02-22T00:00:00.000Z'])
  })
})
