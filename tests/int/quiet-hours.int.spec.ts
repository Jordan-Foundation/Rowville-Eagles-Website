import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { cronJobs, isQuietHour, melbourneHour, RUN_OVERNIGHT, waitsForMorning } from '@/lib/cron-jobs'
import { blockedOvernight, holdUntil, nextSendTime, sendContext } from '@/lib/cron-context'
import { stripeActedAlone } from '@/lib/stripe-events'

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }
// A UTC "m h * * *" schedule → the Melbourne time it fires on a given day
const melb = (schedule: string, ymd: string) => {
  const [m, h] = schedule.split(' ').map(Number)
  const at = new Date(`${ymd}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`)
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(at)
}
const night = new Date('2026-12-08T19:07:00Z') // 6:07am AEDT
const morning = new Date('2026-12-08T22:07:00Z') // 9:07am AEDT

describe('Sending hours for families: 9am–9pm Melbourne', () => {
  it('the daily jobs run after 9am all year (daylight saving and not)', () => {
    const daily = vercel.crons.find((c) => c.path === '/cron/daily')!.schedule
    expect(melb(daily, '2026-12-08')).toBe('10:07') // AEDT, summer
    expect(melb(daily, '2027-07-08')).toBe('09:07') // AEST, winter
  })

  it('quiet hours are 9pm to 9am Melbourne time, whatever the season', () => {
    expect(melbourneHour(new Date('2026-12-08T21:59:00Z'))).toBe(8) // 8:59am AEDT
    expect(isQuietHour(new Date('2026-12-08T21:59:00Z'))).toBe(true)
    expect(isQuietHour(new Date('2026-12-08T22:00:00Z'))).toBe(false) // 9am
    expect(isQuietHour(new Date('2026-12-08T09:59:00Z'))).toBe(false) // 8:59pm
    expect(isQuietHour(new Date('2026-12-08T10:00:00Z'))).toBe(true) // 9pm
    expect(isQuietHour(new Date('2027-07-08T22:59:00Z'))).toBe(true) // 8:59am AEST
    expect(isQuietHour(new Date('2027-07-08T23:00:00Z'))).toBe(false) // 9am AEST
  })

  it('hourly family messages wait for the morning; staff-only jobs keep running', () => {
    for (const name of ['tournamentInvites', 'paymentPlans', 'scheduledPromotions', 'portalLaunch', 'trialGroups', 'referrals', 'announcements']) {
      expect(waitsForMorning('messages', name, night)).toBe(true)
      expect(waitsForMorning('messages', name, morning)).toBe(false)
    }
    expect(waitsForMorning('messages', 'staffAlerts', night)).toBe(false)
    expect(waitsForMorning('messages', 'financeGmail', night)).toBe(false)
    expect(waitsForMorning('frequent', 'coachWrapUps', night)).toBe(false)
  })

  it('every overnight job exists (no typos); the hourly group runs at 9:07am to catch up; held messages go every 5 minutes', () => {
    for (const name of RUN_OVERNIGHT) expect(Object.keys(cronJobs.messages)).toContain(name)
    expect(vercel.crons.find((c) => c.path === '/cron/messages')!.schedule).toBe('7 * * * *')
    expect(Object.keys(cronJobs.frequent)).toContain('heldMessages')
  })

  it('safety net: an automatic message from a scheduled job in quiet hours is held back; ones people send are not', () => {
    expect(blockedOvernight()).toBe(null) // not in a scheduled job (someone pressed a button)
    expect(sendContext.run({ kind: 'cron', group: 'daily', name: 'invoiceReminders', now: night }, blockedOvernight)).toBe('daily/invoiceReminders')
    expect(sendContext.run({ kind: 'cron', group: 'daily', name: 'invoiceReminders', now: morning }, blockedOvernight)).toBe(null)
    expect(sendContext.run({ kind: 'cron', group: 'messages', name: 'tournamentInvites', now: night }, blockedOvernight)).toBe('messages/tournamentInvites')
    expect(sendContext.run({ kind: 'cron', group: 'messages', name: 'staffAlerts', now: night }, blockedOvernight)).toBe(null)
    expect(sendContext.run({ kind: 'cron', group: 'frequent', name: 'coachWrapUps', now: night }, blockedOvernight)).toBe(null)
  })

  it('something automatic overnight (a Stripe renewal) is held until the next 9am', () => {
    expect(nextSendTime(new Date('2026-12-08T16:00:00Z')).toISOString()).toBe('2026-12-08T22:00:00.000Z') // 3am → 9am same day
    expect(nextSendTime(new Date('2026-12-08T11:30:00Z')).toISOString()).toBe('2026-12-08T22:00:00.000Z') // 10:30pm → 9am next morning (22:00 UTC)
    expect(nextSendTime(new Date('2027-07-08T12:00:00Z')).toISOString()).toBe('2027-07-08T23:00:00.000Z') // 10pm AEST → 9am AEST
    const at3am = new Date('2026-12-08T16:00:00Z')
    expect(sendContext.run({ kind: 'hold', source: 'stripe:invoice.payment_failed', now: at3am }, holdUntil)).toEqual({ until: new Date('2026-12-08T22:00:00Z'), source: 'stripe:invoice.payment_failed' })
    expect(sendContext.run({ kind: 'hold', source: 'stripe:invoice.paid', now: morning }, holdUntil)).toBe(null)
    expect(sendContext.run({ kind: 'cron', group: 'messages', name: 'x', now: at3am }, holdUntil)).toBe(null)
  })

  it('which Stripe events count as Stripe acting on its own', () => {
    const ev = (type: string, o: { request?: string | null; billing_reason?: string } = {}) => ({ type, request: { id: o.request ?? null, idempotency_key: null }, data: { object: { billing_reason: o.billing_reason } } }) as never
    expect(stripeActedAlone(ev('invoice.payment_failed', { billing_reason: 'subscription_cycle' }))).toBe(true)
    expect(stripeActedAlone(ev('invoice.paid', { billing_reason: 'subscription_cycle' }))).toBe(true)
    expect(stripeActedAlone(ev('customer.subscription.updated'))).toBe(true)
    expect(stripeActedAlone(ev('checkout.session.expired'))).toBe(true)
    expect(stripeActedAlone(ev('checkout.session.completed'))).toBe(false) // the family just paid
    expect(stripeActedAlone(ev('invoice.paid', { billing_reason: 'subscription_create' }))).toBe(false)
    expect(stripeActedAlone(ev('customer.subscription.created'))).toBe(false)
    expect(stripeActedAlone(ev('customer.subscription.updated', { request: 'req_123' }))).toBe(false) // we (or staff) asked for it
  })
})
