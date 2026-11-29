/**
 * Payment plans for Rowville Eagles registration (pure — unit tested). Melbourne/Sydney dates.
 *
 * - Monthly: 3 payments — today, then 1 and 2 months later. Fortnightly: 6 payments — today, then every 2 weeks.
 * - Equal instalments in cents; any rounding difference goes on the final instalment. No fees.
 * - A failed charge is retried twice, 2 days apart; after the third failure the instalment is overdue.
 */
import { localToUtc, localYmd } from '../../lib/time'

export type Frequency = 'monthly' | 'fortnightly'
export type PlanSettings = { monthlyCount: number; fortnightlyCount: number; planMonths: number }
export const PLAN_DEFAULTS: PlanSettings = { monthlyCount: 3, fortnightlyCount: 6, planMonths: 3 }

const cents = (n: number) => Math.round(n * 100)

/** "2027-01-31" + 1 month → "2027-02-28" (end of a shorter month). */
export function addMonths(ymd: string, n: number) {
  const [y, m, d] = ymd.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

export function addDaysYmd(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Split a total into `count` equal amounts (in dollars), rounding difference on the last one. */
export function splitAmounts(total: number, count: number) {
  const t = cents(total)
  const each = Math.floor(t / count)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? t - each * (count - 1) : each) / 100)
}

export type Instalment = { n: number; dueYmd: string; dueAt: string; amount: number }

/** The full schedule: first payment today, the rest on the same local day each month / every 2 weeks (charged 9am). */
export function planSchedule(total: number, frequency: Frequency, start: Date, s: PlanSettings = PLAN_DEFAULTS): Instalment[] {
  const count = frequency === 'monthly' ? s.monthlyCount : s.fortnightlyCount
  const today = localYmd(start)
  return splitAmounts(total, count).map((amount, i) => {
    const dueYmd = i === 0 ? today : frequency === 'monthly' ? addMonths(today, i) : addDaysYmd(today, 14 * i)
    return { n: i + 1, dueYmd, dueAt: i === 0 ? start.toISOString() : localToUtc(dueYmd, '09:00').toISOString(), amount }
  })
}

/** Plans are offered while every instalment is at least Stripe's minimum charge. */
export const planAllowed = (total: number, frequency: Frequency, s: PlanSettings = PLAN_DEFAULTS) => splitAmounts(total, frequency === 'monthly' ? s.monthlyCount : s.fortnightlyCount).every((a) => a >= 0.5)

export const RETRY_DAYS = 2
export const MAX_ATTEMPTS = 3

export type InstalmentState = { status: 'scheduled' | 'paid' | 'failed' | 'overdue' | 'cancelled'; dueAt: string; attempts?: number | null; nextAttemptAt?: string | null }

/** Should the job try to charge this instalment now? */
export function chargeDue(i: InstalmentState, now: Date) {
  if (i.status === 'scheduled') return new Date(i.dueAt) <= now
  if (i.status === 'failed') return Boolean(i.nextAttemptAt) && new Date(i.nextAttemptAt!) <= now
  return false
}

/** After a failed attempt: retry in 2 days, or overdue once 3 attempts have failed. */
export function afterFailure(attempts: number, now: Date): { status: 'failed' | 'overdue'; attempts: number; nextAttemptAt: string | null } {
  const n = attempts + 1
  if (n >= MAX_ATTEMPTS) return { status: 'overdue', attempts: n, nextAttemptAt: null }
  return { status: 'failed', attempts: n, nextAttemptAt: new Date(now.getTime() + RETRY_DAYS * 86_400_000).toISOString() }
}

export type PlanStatus = 'active' | 'overdue' | 'completed' | 'paused' | 'cancelled'

/** The plan's status from its instalments (pause and cancel are set by Management and kept). */
export function planStatus(instalments: Pick<InstalmentState, 'status'>[], current?: PlanStatus | null): PlanStatus {
  if (current === 'cancelled' || current === 'paused') return current
  if (instalments.every((i) => i.status === 'paid')) return 'completed'
  if (instalments.some((i) => i.status === 'overdue')) return 'overdue'
  return 'active'
}

export function planTotals(instalments: { status: string; amount: number }[]) {
  const total = instalments.reduce((t, i) => t + cents(i.amount), 0)
  const paid = instalments.filter((i) => i.status === 'paid').reduce((t, i) => t + cents(i.amount), 0)
  return { total: total / 100, paid: paid / 100, remaining: (total - paid) / 100 }
}

/** Move every unpaid instalment by `days` (Management "move the schedule"). */
export function shiftUnpaid<T extends { status: string; dueAt: string; nextAttemptAt?: string | null }>(instalments: T[], days: number): T[] {
  const ms = days * 86_400_000
  return instalments.map((i) => (i.status === 'paid' || i.status === 'cancelled' ? i : { ...i, dueAt: new Date(new Date(i.dueAt).getTime() + ms).toISOString(), ...(i.nextAttemptAt ? { nextAttemptAt: new Date(new Date(i.nextAttemptAt).getTime() + ms).toISOString() } : {}) }))
}
