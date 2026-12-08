import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Sending hours: families get nothing automatic between 9pm and 7am Melbourne time.
 * - The daily group runs at 21:07 UTC = 8:07am in summer (AEDT) / 7:07am in winter (AEST) — see vercel.json.
 * - The hourly group's jobs wait overnight and catch up at 7:07am (they're sweeps, so nothing is lost and
 *   reminders are worded at the time they go). Only these, which never message families, run around the clock.
 * - The 5-minute group only messages staff and coaches (trial alerts, session wrap-ups); cleanup sends nothing.
 * Messages a person sends from a page (e.g. Management inviting players at 10pm) still go straight away.
 */
export const QUIET_FROM = 21
export const QUIET_TO = 7
export const RUN_OVERNIGHT = new Set(['sessionLengths', 'financeGmail', 'staffAlerts', 'reflectionWelfare', 'financeReport'])
export const melbourneHour = (at: Date) => Number(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', hourCycle: 'h23' }).format(at))
export const isQuietHour = (at: Date) => { const h = melbourneHour(at); return h >= QUIET_FROM || h < QUIET_TO }
/** True when this scheduled job should wait for the morning instead of running now. */
export const waitsForMorning = (group: string, name: string, at: Date) => group === 'messages' && !RUN_OVERNIGHT.has(name) && isQuietHour(at)

/** Which scheduled job is running (set by /cron/<group>), so the senders can tell automatic messages from ones a person sent. */
export const cronContext = new AsyncLocalStorage<{ group: string; name: string; now: Date }>()

/**
 * Last safety check in sendEmail / sendSms: an automatic email or text from a scheduled job that
 * shouldn't be running overnight is not sent (the job should have waited, see waitsForMorning).
 */
export function blockedOvernight(): string | null {
  const c = cronContext.getStore()
  if (!c || c.group === 'frequent' || c.group === 'cleanup' || RUN_OVERNIGHT.has(c.name) || !isQuietHour(c.now)) return null
  return `${c.group}/${c.name}`
}
