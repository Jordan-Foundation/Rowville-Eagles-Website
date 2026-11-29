import type { Metadata } from 'next'
import Link from 'next/link'
import { requireDirector } from '@/finance/assist/access'
import { payload } from '@/lib/payload'
import { formatAUD, formatDate } from '@/lib/format'
import { DEFAULT_DECISION_EMAILS } from '@/finance/assist/collections'
import { scholarshipSummary } from '@/finance/assist/scholarships'
import { scholarshipSettingsAction } from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Scholarships', robots: { index: false } }

const STATUS: Record<string, string> = { new: 'New', approved_full: 'Approved — full', approved_partial: 'Approved — part', declined: 'Declined' }
const LEVEL: Record<string, string> = { full: 'Full', part: 'Part', unsure: 'Not sure' }
const input = 'min-h-10 w-full border border-line bg-surface px-2 text-sm'

/** Directors only: scholarship applications, this season's totals and the fund. */
export default async function ScholarshipsPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  await requireDirector()
  const sp = await searchParams
  const p = await payload()
  const season = new Date().getFullYear() + (new Date().getMonth() >= 9 ? 1 : 0)
  const [{ docs }, sum, settings] = await Promise.all([
    p.find({ collection: 'scholarship-applications', sort: '-createdAt', limit: 500, depth: 0, overrideAccess: true, pagination: false }),
    scholarshipSummary(p, season),
    p.findGlobal({ slug: 'scholarship-settings', depth: 0, overrideAccess: true }),
  ])
  const t = { ...DEFAULT_DECISION_EMAILS, ...Object.fromEntries(Object.entries(settings).filter(([, v]) => typeof v === 'string' && v)) } as typeof DEFAULT_DECISION_EMAILS
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-semibold uppercase">Scholarships</h2>
        <p className="text-sm text-muted">Directors only. Families apply from the Rowville Eagles registration page; nothing here is shown on player or team screens.</p>
      </div>
      {sp.done && <p role="status" className="border border-emerald-400/40 p-3 text-sm text-emerald-200">{sp.done}</p>}
      <dl className="grid gap-3 sm:grid-cols-4" aria-label="This season" data-summary>
        <div className="border border-line p-4"><dt className="text-xs text-muted">Scholarships {season}</dt><dd className="text-2xl font-semibold" data-count>{sum.count}</dd></div>
        <div className="border border-line p-4"><dt className="text-xs text-muted">Total given</dt><dd className="text-2xl font-semibold" data-total>{formatAUD(sum.total)}</dd></div>
        <div className="border border-line p-4"><dt className="text-xs text-muted">Fund set aside</dt><dd className="text-2xl font-semibold">{sum.fund !== null ? formatAUD(sum.fund) : '—'}</dd></div>
        <div className="border border-line p-4"><dt className="text-xs text-muted">Fund remaining</dt><dd className="text-2xl font-semibold" data-remaining>{sum.remaining !== null ? formatAUD(sum.remaining) : '—'}</dd></div>
      </dl>
      <table className="w-full text-left text-sm" aria-label="Applications">
        <thead className="text-xs text-muted"><tr>{['Received', 'Family', 'Player(s)', 'Support', 'Status', 'Covered'].map((h) => <th key={h} className="py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {docs.map((a) => (
            <tr key={a.id} data-application={a.status}>
              <td className="py-2">{formatDate(a.createdAt, { day: 'numeric', month: 'short' })}</td>
              <td className="py-2"><Link href={`/management/finance/scholarships/${a.id}`} className="font-semibold underline">{a.parentName}</Link></td>
              <td className="py-2">{a.players}</td>
              <td className="py-2">{LEVEL[a.supportLevel] ?? a.supportLevel}</td>
              <td className="py-2">{STATUS[a.status] ?? a.status}</td>
              <td className="py-2">{a.amountApproved ? formatAUD(a.amountApproved) : '—'}</td>
            </tr>
          ))}
          {!docs.length && <tr><td colSpan={6} className="py-6 text-muted">No applications yet.</td></tr>}
        </tbody>
      </table>
      <form action={scholarshipSettingsAction} className="space-y-3 border border-line p-5" aria-label="Fund and decision emails">
        <h3 className="font-display text-xl font-semibold uppercase">Fund and decision emails</h3>
        <label className="grid max-w-xs gap-1 text-sm">Fund set aside this season (AUD, optional)<input type="number" name="fund" min={0} step="1" defaultValue={sum.fund ?? ''} className={input} /></label>
        <p className="text-xs text-muted">Placeholders: {'{parent} {player} {covered} {remaining}'}. Blank line = new paragraph.</p>
        {(['full', 'partial', 'declined'] as const).map((k) => (
          <fieldset key={k} className="space-y-2">
            <legend className="text-sm font-semibold">{k === 'full' ? 'Approved in full' : k === 'partial' ? 'Approved — part of the fee' : 'Declined'}</legend>
            <input name={`${k}Subject`} defaultValue={t[`${k}Subject`]} aria-label={`${k} subject`} className={input} />
            <textarea name={`${k}Body`} rows={6} defaultValue={t[`${k}Body`]} aria-label={`${k} message`} className={`${input} py-2`} />
          </fieldset>
        ))}
        <button className="min-h-11 bg-white px-5 text-xs font-semibold uppercase tracking-[0.15em] text-black">Save</button>
      </form>
    </div>
  )
}
