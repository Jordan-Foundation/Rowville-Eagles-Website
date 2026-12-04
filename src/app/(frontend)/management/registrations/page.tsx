import type { Metadata } from 'next'
import Link from 'next/link'
import { requireManagement } from '@/lib/management'
import { payload, formatAUD, formatDate } from '@/lib/payload'
import { eaglesPaid, filterRows, rfaPaid } from '@/registrations/paid'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Paid registrations', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
type Search = { tab?: string; season?: string; what?: string; team?: string; q?: string }

/** Everyone who has paid: Rowville Eagles registrations or RFA tournament places — filter, then download. */
export default async function PaidRegistrationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireManagement('/management/registrations')
  const sp = await searchParams
  const tab = sp.tab === 'rfa' ? 'rfa' : 'eagles'
  const p = await payload()
  const all = tab === 'rfa' ? await rfaPaid(p) : await eaglesPaid(p)
  const seasons = [...new Set(all.map((r) => r.season).filter((x): x is number => Boolean(x)))].sort((a, b) => b - a)
  const season = sp.season === 'all' ? null : Number(sp.season) || seasons[0] || null
  const inSeason = filterRows(all, { season })
  const whats = [...new Set(inSeason.map((r) => r.what).filter(Boolean))].sort()
  const teams = [...new Set(inSeason.filter((r) => !sp.what || r.what === sp.what).map((r) => r.team).filter(Boolean))].sort()
  const rows = filterRows(all, { season, what: sp.what || undefined, team: sp.team || undefined, q: sp.q })
  const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0)
  const qs = (o: Record<string, string | number | null | undefined>) => '?' + new URLSearchParams(Object.entries({ tab, season: season ?? 'all', what: sp.what, team: sp.team, q: sp.q, ...o }).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString()
  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="font-display text-4xl font-semibold uppercase tracking-tight">Paid registrations</h1>
        <p className="mt-2 max-w-3xl text-muted">Every player who has paid — by card, payment plan, scholarship, or before the portal — for a Rowville Eagles registration or an RFA tournament place.</p>
      </div>
      <nav className="flex gap-2" aria-label="Registrations">
        {([['eagles', 'Rowville Eagles'], ['rfa', 'RFA tournaments']] as const).map(([k, label]) => (
          <Link key={k} href={`/management/registrations?tab=${k}`} aria-current={tab === k ? 'page' : undefined} className={`border px-4 py-2 text-sm ${tab === k ? 'border-white' : 'border-line text-muted'}`}>{label}</Link>
        ))}
      </nav>
      <form className="flex flex-wrap items-end gap-2" aria-label="Filter">
        <input type="hidden" name="tab" value={tab} />
        <label className="grid gap-1 text-xs text-muted">Season<select name="season" defaultValue={season ?? 'all'} className={input}><option value="all">All seasons</option>{seasons.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
        <label className="grid gap-1 text-xs text-muted">{tab === 'rfa' ? 'Tournament' : 'Registration'}<select name="what" defaultValue={sp.what ?? ''} className={input}><option value="">All</option>{whats.map((w) => <option key={w} value={w}>{w}</option>)}</select></label>
        <label className="grid gap-1 text-xs text-muted">{tab === 'rfa' ? 'Squad' : 'Team'}<select name="team" defaultValue={sp.team ?? ''} className={input}><option value="">All</option>{teams.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label className="grid gap-1 text-xs text-muted">Search<input name="q" defaultValue={sp.q ?? ''} placeholder="Player, parent or email" className={input} /></label>
        <button className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]">Filter</button>
        <a href={`/management/registrations/export${qs({})}`} className="ml-auto min-h-10 bg-white px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-black" data-export>Download (CSV)</a>
      </form>
      <p className="text-sm" data-paid-summary><strong>{rows.length}</strong> paid {rows.length === 1 ? 'player' : 'players'}{total ? ` · ${formatAUD(total)}` : ''}</p>
      <div className="overflow-x-auto border border-line">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="text-xs text-muted"><tr>{['Player', 'Age group', tab === 'rfa' ? 'Tournament' : 'Registration', tab === 'rfa' ? 'Squad' : 'Team', 'Parent', 'Paid', 'Amount', 'How'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.key} data-paid={r.player} className="align-top">
                <td className="px-3 py-2 font-semibold">{r.player}</td>
                <td className="px-3 py-2">{r.ageGroup}{r.born ? <span className="block text-xs text-muted">born {r.born}</span> : null}</td>
                <td className="px-3 py-2">{r.what}</td>
                <td className="px-3 py-2">{r.team || <span className="text-muted">—</span>}</td>
                <td className="px-3 py-2">{r.parent}<span className="block text-xs text-muted">{r.email}{r.phone ? ` · ${r.phone}` : ''}</span></td>
                <td className="px-3 py-2">{r.paidAt ? formatDate(r.paidAt, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                <td className="px-3 py-2">{r.amount !== null ? formatAUD(r.amount) : '—'}</td>
                <td className="px-3 py-2 text-xs">{r.how}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="px-3 py-6 text-muted">No paid registrations match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
