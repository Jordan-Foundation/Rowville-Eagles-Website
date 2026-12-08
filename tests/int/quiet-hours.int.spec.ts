import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { cronJobs, isQuietHour, melbourneHour, RUN_OVERNIGHT, waitsForMorning } from '@/lib/cron-jobs'
import { blockedOvernight, cronContext } from '@/lib/cron-context'

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }
// A UTC "m h * * *" schedule → the Melbourne time it fires on a given day
const melb = (schedule: string, ymd: string) => {
  const [m, h] = schedule.split(' ').map(Number)
  const at = new Date(`${ymd}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`)
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(at)
}

describe('Sending hours (Melbourne)', () => {
  it('the daily jobs run after 7am all year (daylight saving and not)', () => {
    const daily = vercel.crons.find((c) => c.path === '/cron/daily')!.schedule
    expect(melb(daily, '2026-12-08')).toBe('08:07') // AEDT, summer
    expect(melb(daily, '2027-07-08')).toBe('07:07') // AEST, winter
  })

  it('quiet hours are 9pm to 7am Melbourne time, whatever the season', () => {
    expect(melbourneHour(new Date('2026-12-08T19:59:00Z'))).toBe(6) // 6:59am AEDT
    expect(isQuietHour(new Date('2026-12-08T19:59:00Z'))).toBe(true)
    expect(isQuietHour(new Date('2026-12-08T20:00:00Z'))).toBe(false) // 7am
    expect(isQuietHour(new Date('2026-12-08T09:59:00Z'))).toBe(false) // 8:59pm
    expect(isQuietHour(new Date('2026-12-08T10:00:00Z'))).toBe(true) // 9pm
    expect(isQuietHour(new Date('2027-07-08T20:59:00Z'))).toBe(true) // 6:59am AEST
    expect(isQuietHour(new Date('2027-07-08T21:00:00Z'))).toBe(false) // 7am AEST
  })

  it('hourly family messages wait for the morning; staff-only jobs keep running', () => {
    const night = new Date('2026-12-08T16:07:00Z') // 3:07am
    const day = new Date('2026-12-08T22:07:00Z') // 9:07am
    for (const name of ['tournamentInvites', 'paymentPlans', 'scheduledPromotions', 'portalLaunch', 'trialGroups', 'referrals', 'announcements']) {
      expect(waitsForMorning('messages', name, night)).toBe(true)
      expect(waitsForMorning('messages', name, day)).toBe(false)
    }
    expect(waitsForMorning('messages', 'staffAlerts', night)).toBe(false)
    expect(waitsForMorning('messages', 'financeGmail', night)).toBe(false)
    expect(waitsForMorning('frequent', 'coachWrapUps', night)).toBe(false)
  })

  it('every overnight job exists (no typos), and the hourly group runs at 7:07am to catch up', () => {
    for (const name of RUN_OVERNIGHT) expect(Object.keys(cronJobs.messages)).toContain(name)
    expect(vercel.crons.find((c) => c.path === '/cron/messages')!.schedule).toBe('7 * * * *')
  })

  it('safety net: an automatic email or text from a scheduled job overnight is held back; ones people send are not', () => {
    const night = new Date('2026-12-08T19:07:00Z') // 6:07am
    const day = new Date('2026-12-08T21:07:00Z') // 8:07am
    expect(blockedOvernight()).toBe(null) // not in a scheduled job (someone pressed a button)
    expect(cronContext.run({ group: 'daily', name: 'invoiceReminders', now: night }, blockedOvernight)).toBe('daily/invoiceReminders')
    expect(cronContext.run({ group: 'daily', name: 'invoiceReminders', now: day }, blockedOvernight)).toBe(null)
    expect(cronContext.run({ group: 'messages', name: 'tournamentInvites', now: night }, blockedOvernight)).toBe('messages/tournamentInvites')
    expect(cronContext.run({ group: 'messages', name: 'staffAlerts', now: night }, blockedOvernight)).toBe(null)
    expect(cronContext.run({ group: 'frequent', name: 'coachWrapUps', now: night }, blockedOvernight)).toBe(null)
  })
})
