import type { Metadata } from 'next'
import Link from 'next/link'
import { requireFinance } from '@/finance/access'
import { payload } from '@/lib/payload'
import { formatAUD, formatDate } from '@/lib/format'
import { planTotals } from '@/finance/assist/plan-rules'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Payment plans', robots: { index: false } }

const PLAN_STATUS: Record<string, [string, string]> = {
  active: ['On track', 'border-line text-muted'],
  overdue: ['Overdue', 'border-red-400 bg-red-500/20 text-red-200'],
  completed: ['Completed', 'border-emerald-400/70 text-emerald-200'],
  paused: ['Paused', 'border-amber-400/70 text-amber-200'],
  cancelled: ['Cancelled', 'border-line text-muted'],
}

/** Rowville Eagles registration payment plans: who's on one, what's paid, what's next. */
export default async function PlansPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireFinance('/management/finance/plans')
  const sp = await searchParams
  const { docs } = await (await payload()).find({ collection: 'payment-plans', where: sp.status ? { status: { equals: sp.status } } : {}, sort: '-createdAt', limit: 500, depth: 0, overrideAccess: true, pagination: false })
  const rows = docs.map((pl) => {
    const ins = [...(pl.instalments ?? [])].sort((a, b) => a.n - b.n)
    const t = planTotals(ins)
    const next = ins.find((i) => i.status === 'scheduled' || i.status === 'failed' || i.status === 'overdue')
    return { pl, t, next }
  })
  const live = rows.filter((r) => ['active', 'overdue', 'paused'].includes(r.pl.status))
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold uppercase">Payment plans</h2>
          <p className="text-sm text-muted">Rowville Eagles registration split into automatic payments. {live.length} active · {formatAUD(live.reduce((s, r) => s + r.t.remaining, 0))} still to come.</p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filter">
          {[['', 'All'], ['active', 'On track'], ['overdue', 'Overdue'], ['paused', 'Paused'], ['completed', 'Completed'], ['cancelled', 'Cancelled']].map(([k, l]) => <Link key={k} href={k ? `?status=${k}` : '?'} className={`border px-3 py-1.5 ${(sp.status ?? '') === k ? 'border-white' : 'border-line text-muted'}`}>{l}</Link>)}
        </nav>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm" aria-label="Payment plans">
          <thead className="text-xs text-muted"><tr>{['Player', 'Plan', 'Total', 'Paid', 'Remaining', 'Next payment', 'Status'].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ pl, t, next }) => (
              <tr key={pl.id} data-plan-row={pl.playerName}>
                <td className="px-2 py-2"><Link href={`/management/finance/plans/${pl.id}`} className="font-semibold underline">{pl.playerName}</Link></td>
                <td className="px-2 py-2">{pl.frequency === 'monthly' ? 'Monthly' : 'Fortnightly'} · {(pl.instalments ?? []).length}</td>
                <td className="px-2 py-2">{formatAUD(t.total)}</td>
                <td className="px-2 py-2">{formatAUD(t.paid)}</td>
                <td className="px-2 py-2">{formatAUD(t.remaining)}</td>
                <td className="px-2 py-2">{next && pl.status !== 'cancelled' && pl.status !== 'completed' ? `${formatAUD(next.amount)} · ${formatDate(next.status === 'failed' && next.nextAttemptAt ? next.nextAttemptAt : next.dueAt, { day: 'numeric', month: 'short' })}` : '—'}</td>
                <td className="px-2 py-2"><span className={`border px-2 py-0.5 text-xs font-semibold ${PLAN_STATUS[pl.status]?.[1] ?? ''}`} data-status={pl.status}>{PLAN_STATUS[pl.status]?.[0] ?? pl.status}</span></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="px-2 py-6 text-muted">No payment plans yet. Families choose one from “Need financial assistance?” when paying registration.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
