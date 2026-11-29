import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireFinance } from '@/finance/access'
import { payload } from '@/lib/payload'
import { formatAUD, formatDate } from '@/lib/format'
import { planTotals } from '@/finance/assist/plan-rules'
import { planAction } from '../actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Payment plan', robots: { index: false } }

const btn = 'min-h-10 border px-3 text-xs font-semibold uppercase tracking-[0.12em]'
const STATUS: Record<string, string> = { scheduled: 'Scheduled', paid: 'Paid', failed: 'Failed — will retry', overdue: 'Overdue', cancelled: 'Cancelled' }
const VIA: Record<string, string> = { checkout: 'at checkout', card: 'card', payoff: 'paid off early', manual: 'marked paid' }

export default async function PlanDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string }> }) {
  await requireFinance('/management/finance/plans')
  const { id } = await params
  const sp = await searchParams
  const pl = await (await payload()).findByID({ collection: 'payment-plans', id: Number(id), depth: 0, overrideAccess: true, disableErrors: true })
  if (!pl) notFound()
  const ins = [...(pl.instalments ?? [])].sort((a, b) => a.n - b.n)
  const t = planTotals(ins)
  const open = !['completed', 'cancelled'].includes(pl.status)
  const F = ({ op, children, className = '' }: { op: string; children: React.ReactNode; className?: string }) => (
    <form action={planAction} className={className}><input type="hidden" name="plan" value={pl.id} /><input type="hidden" name="op" value={op} />{children}</form>
  )
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/management/finance/plans" className="text-sm text-muted hover:text-ink">← Payment plans</Link>
      <div>
        <h2 className="font-display text-3xl font-semibold uppercase">{pl.playerName}</h2>
        <p className="text-muted">{pl.program} · {pl.frequency === 'monthly' ? 'Monthly' : 'Fortnightly'} · {formatAUD(t.paid)} of {formatAUD(t.total)} paid · {formatAUD(t.remaining)} remaining · status <strong data-plan-status>{pl.status}</strong></p>
      </div>
      {sp.done && <p role="status" className="border border-emerald-400/40 p-3 text-sm text-emerald-200">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-400/40 p-3 text-sm text-red-200">{sp.error}</p>}
      <table className="w-full text-left text-sm" aria-label="Payments">
        <thead className="text-xs text-muted"><tr>{['#', 'Due', 'Amount', 'Status', ''].map((h) => <th key={h} className="py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {ins.map((i) => (
            <tr key={i.n} data-instalment={i.n} data-status={i.status}>
              <td className="py-2">{i.n}</td>
              <td className="py-2">{formatDate(i.dueAt, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</td>
              <td className="py-2">{formatAUD(i.amount)}</td>
              <td className="py-2">{STATUS[i.status] ?? i.status}{i.paidVia ? ` (${VIA[i.paidVia] ?? i.paidVia})` : ''}{i.status === 'failed' && i.nextAttemptAt ? ` · next try ${formatDate(i.nextAttemptAt, { day: 'numeric', month: 'short' })}` : ''}{i.lastError && i.status !== 'paid' ? <span className="block text-xs text-muted">{i.lastError}</span> : null}</td>
              <td className="py-2 text-right">{open && i.status !== 'paid' && i.status !== 'cancelled' && <F op="mark-paid"><input type="hidden" name="n" value={i.n} /><button className={`${btn} border-line`}>Mark paid</button></F>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {open && (
        <div className="space-y-4 border border-line p-5">
          <div className="flex flex-wrap gap-2">
            {pl.status === 'paused' ? <F op="resume"><button className={`${btn} border-white`}>Resume</button></F> : <F op="pause"><button className={`${btn} border-amber-400/60 text-amber-200`}>Pause</button></F>}
          </div>
          <F op="shift" className="flex flex-wrap items-end gap-2 text-sm">
            <label className="grid gap-1">Move unpaid payments by (days)<input type="number" name="days" min={-120} max={120} defaultValue={7} className="min-h-10 w-28 border border-line bg-surface px-2" /></label>
            <button className={`${btn} border-white`}>Move payments</button>
          </F>
          <F op="cancel" className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> Cancel the plan (no more payments)</label>
            <button className={`${btn} border-red-400/60 text-red-200`}>Cancel plan</button>
          </F>
        </div>
      )}
    </div>
  )
}
