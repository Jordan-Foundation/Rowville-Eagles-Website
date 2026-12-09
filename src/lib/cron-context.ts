import { AsyncLocalStorage } from 'node:async_hooks'
import { localToUtc, localYmd } from './time'

/**
 * Sending hours for families (clients): automatic emails, texts and app notifications only go out
 * between 9am and 9pm Melbourne time.
 * - The daily group runs at 23:07 UTC = 10:07am in summer (AEDT) / 9:07am in winter (AEST) — see vercel.json.
 * - The hourly group's family jobs wait overnight and catch up at 9:07am (they're sweeps, so nothing is lost and
 *   reminders are worded at the time they go). Only RUN_OVERNIGHT, which never message families, run around the clock.
 * - Messages Stripe sets off on its own overnight (a renewal or weekly charge, a failed payment) are held and
 *   sent at 9am (see held.ts).
 * - The 5-minute group only messages staff and coaches (trial alerts, session wrap-ups); cleanup sends nothing.
 * Staff alerts keep their own quiet hours (9pm–7am, staff-feed/rules). Messages a person sends from a page
 * (e.g. Management inviting players at 10pm, a family's own booking confirmation) still go straight away.
 */
export const QUIET_FROM = 21 // 9pm
export const QUIET_TO = 9 // 9am
export const RUN_OVERNIGHT = new Set(['sessionLengths', 'financeGmail', 'staffAlerts', 'reflectionWelfare', 'financeReport'])
export const melbourneHour = (at: Date) => Number(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', hourCycle: 'h23' }).format(at))
export const isQuietHour = (at: Date) => { const h = melbourneHour(at); return h >= QUIET_FROM || h < QUIET_TO }
/** True when this scheduled job should wait for the morning instead of running now. */
export const waitsForMorning = (group: string, name: string, at: Date) => group === 'messages' && !RUN_OVERNIGHT.has(name) && isQuietHour(at)

/** The next 9am in Melbourne (today's if it's before 9am, otherwise tomorrow's). */
export function nextSendTime(at: Date): Date {
  const day = localYmd(melbourneHour(at) < QUIET_TO ? at : new Date(at.getTime() + 24 * 3_600_000))
  return localToUtc(day, `${String(QUIET_TO).padStart(2, '0')}:00`)
}

type Ctx = { kind: 'cron'; group: string; name: string; now: Date } | { kind: 'hold'; source: string; now: Date }
/** What set off the messages being sent now: a scheduled job, or something automatic to hold overnight (e.g. a Stripe renewal). */
export const sendContext = new AsyncLocalStorage<Ctx>()

/**
 * Last safety check in sendEmail / sendSms / notifyUser: an automatic message from a scheduled job that
 * shouldn't be running in quiet hours is not sent (the job should have waited, see waitsForMorning).
 */
export function blockedOvernight(): string | null {
  const c = sendContext.getStore()
  if (!c || c.kind !== 'cron' || c.group === 'frequent' || c.group === 'cleanup' || RUN_OVERNIGHT.has(c.name) || !isQuietHour(c.now)) return null
  return `${c.group}/${c.name}`
}

/** When an automatic message (not a scheduled job) arrives in quiet hours: hold it until this time. */
export function holdUntil(): { until: Date; source: string } | null {
  const c = sendContext.getStore()
  if (!c || c.kind !== 'hold' || !isQuietHour(c.now)) return null
  return { until: nextSendTime(c.now), source: c.source }
}
