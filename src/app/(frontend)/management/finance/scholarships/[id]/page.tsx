import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireDirector } from '@/finance/assist/access'
import { payload } from '@/lib/payload'
import { formatAUD, formatDate } from '@/lib/format'
import { decisionAction } from '../actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Scholarship application', robots: { index: false } }

const LEVEL: Record<string, string> = { full: 'Full registration', part: 'Part of the registration', unsure: 'Not sure' }
const btn = 'min-h-10 border px-3 text-xs font-semibold uppercase tracking-[0.12em]'

/** Directors only: one application — the family's answers, private notes and the decision. */
export default async function ApplicationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string }> }) {
  await requireDirector()
  const { id } = await params
  const sp = await searchParams
  const a = await (await payload()).findByID({ collection: 'scholarship-applications', id: Number(id), depth: 0, overrideAccess: true, disableErrors: true })
  if (!a) notFound()
  const F = ({ op, children, className = '' }: { op: string; children: React.ReactNode; className?: string }) => <form action={decisionAction} className={className}><input type="hidden" name="application" value={a.id} /><input type="hidden" name="op" value={op} />{children}</form>
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/management/finance/scholarships" className="text-sm text-muted hover:text-ink">← Scholarships</Link>
      <div>
        <h2 className="font-display text-3xl font-semibold uppercase">{a.parentName}</h2>
        <p className="text-muted">Received {formatDate(a.createdAt, { weekday: 'long', day: 'numeric', month: 'long' })} · {a.players} · registration {formatAUD(a.fee ?? 0)}</p>
      </div>
      {sp.done && <p role="status" className="border border-emerald-400/40 p-3 text-sm text-emerald-200">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-400/40 p-3 text-sm text-red-200">{sp.error}</p>}
      <dl className="space-y-3 border border-line p-5 text-sm">
        <div><dt className="text-muted">Contact</dt><dd>{a.email} · {a.mobile}</dd></div>
        <div><dt className="text-muted">Support that would help</dt><dd>{LEVEL[a.supportLevel] ?? a.supportLevel}</dd></div>
        <div><dt className="text-muted">Their situation</dt><dd className="whitespace-pre-wrap">{a.situation || '—'}</dd></div>
        <div><dt className="text-muted">Payment plan for any remaining amount?</dt><dd>{a.wantsPlan === 'yes' ? 'Yes' : a.wantsPlan === 'no' ? 'No' : '—'}</dd></div>
        <div><dt className="text-muted">Anything else</dt><dd className="whitespace-pre-wrap">{a.other || '—'}</dd></div>
      </dl>
      <F op="notes" className="space-y-2">
        <label className="grid gap-1 text-sm font-semibold">Private notes (directors only)<textarea name="privateNotes" rows={4} defaultValue={a.privateNotes ?? ''} className="border border-line bg-surface px-2 py-2 font-normal" /></label>
        <button className={`${btn} border-white`}>Save notes</button>
      </F>
      {a.status === 'new' ? (
        <section className="space-y-4 border-2 border-amber-400/60 p-5" aria-label="Decision">
          <h3 className="font-display text-xl font-semibold uppercase">Decision</h3>
          <p className="text-sm text-muted">The family is emailed as soon as you decide (Finance → Scholarships has the wording).</p>
          <F op="full" className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> Confirm</label>
            <button className={`${btn} border-emerald-400/60 text-emerald-200`}>Approve in full ({formatAUD(a.fee ?? 0)})</button>
          </F>
          <F op="partial" className="flex flex-wrap items-end gap-3 text-sm">
            <label className="grid gap-1">Amount the club covers (AUD)<input type="number" name="amount" min={1} step="0.01" max={a.fee ?? undefined} className="min-h-10 w-36 border border-line bg-surface px-2" /></label>
            <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> Confirm</label>
            <button className={`${btn} border-white`}>Approve part</button>
          </F>
          <F op="declined" className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> Confirm</label>
            <button className={`${btn} border-red-400/60 text-red-200`}>Decline kindly</button>
          </F>
        </section>
      ) : (
        <p className="border border-line p-4 text-sm" data-decided={a.status}>Decided {a.decidedAt ? formatDate(a.decidedAt, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}: <strong>{a.status === 'approved_full' ? 'approved in full' : a.status === 'approved_partial' ? `approved — the club covers ${formatAUD(a.amountApproved ?? 0)}` : 'declined'}</strong>.</p>
      )}
    </div>
  )
}
