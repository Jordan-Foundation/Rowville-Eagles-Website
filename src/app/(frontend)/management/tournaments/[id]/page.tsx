import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { squadCounts, squadLimit } from '@/tournaments/service'
import { addSquad, updateTournament } from '../actions'
import { TournamentFields } from '../Fields'
import { loadTournament, whenText } from '../data'
import { teamPath, tournamentPath, tournamentsPath, fixturesPath } from '../paths'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Tournament', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'

/** One tournament: a button per team, create a team, and the tournament's details. */
export default async function TournamentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ squad?: string; done?: string; error?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  // Older links (emails, staff feed) pointed at ?squad=<id>: open that team
  if (sp.squad && /^\d+$/.test(sp.squad)) {
    const keep = new URLSearchParams(Object.entries({ done: sp.done, error: sp.error }).filter(([, v]) => v) as [string, string][]).toString()
    redirect(`${teamPath(id, sp.squad)}${keep ? `?${keep}` : ''}`)
  }
  await requireManagement(tournamentPath(id))
  const p = await payload()
  const data = await loadTournament(p, Number(id))
  if (!data) notFound()
  const { t, teams, invites, inTeam } = data
  const all = squadCounts(invites)
  return (
    <div className="max-w-5xl space-y-10 pb-16">
      <header>
        <p><Link href={tournamentsPath} className="text-sm text-muted underline">← Tournament teams</Link></p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">{t.name}</h1>
        <p className="mt-1 text-sm text-muted">{whenText(t)}{t.venue ? ` · ${t.venue}` : ''} · RSVP by {formatDate(t.rsvpDeadline, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{t.fee ? ` · $${t.fee.toFixed(2)} fee` : ' · no fee'}</p>
        {invites.length > 0 && <p className="mt-1 text-sm" data-tournament-counts>{all.paid} confirmed{all.accepted - all.paid ? ` · ${all.accepted - all.paid} still to pay` : ''}{all.noResponse ? ` · ${all.noResponse} waiting for a reply` : ''}{all.declined ? ` · ${all.declined} declined` : ''}</p>}
        {teams.length > 0 && <p className="mt-4"><Link href={fixturesPath(t.id)} className="inline-flex min-h-10 items-center border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em] hover:border-white" data-fixtures-link>All fixtures</Link></p>}
      </header>
      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}

      <section className="space-y-4" aria-label="Teams">
        <h2 className="font-display text-2xl font-semibold uppercase">Teams</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((s) => {
            const c = squadCounts(inTeam(s))
            const limit = squadLimit(t, s)
            return (
              <Link key={s.id} href={teamPath(t.id, s.id)} className="flex flex-col gap-2 border border-line p-4 hover:border-white" data-team={s.name}>
                <span className="font-display text-xl font-semibold uppercase leading-tight">{s.name}</span>
                <span className="text-xs text-muted">{(s.birthYears ?? []).length ? `Born ${(s.birthYears ?? []).join(', ')}` : 'Any age'}</span>
                <span className="text-sm" data-counts={`${c.invited}|${c.accepted}|${c.declined}|${c.noResponse}`}>{c.paid} of {limit} confirmed</span>
                <span className="text-xs text-muted">{c.accepted - c.paid ? `${c.accepted - c.paid} to pay · ` : ''}{c.noResponse} waiting · {c.declined} declined{c.expired ? ` · ${c.expired} expired` : ''}</span>
              </Link>
            )
          })}
          <form action={addSquad} className="grid content-start gap-2 border border-dashed border-line p-4" aria-label="Create a new team">
            <input type="hidden" name="tournament" value={t.id} />
            <p className="font-semibold">Create a new team</p>
            <label className="grid gap-1 text-xs text-muted">Team name<input name="name" required placeholder="U11 Team A" className={input} /></label>
            <div className="flex flex-wrap gap-2">
              <label className="grid gap-1 text-xs text-muted">Years of birth<input name="birthYears" placeholder="2016, 2017" className={`${input} w-32`} /></label>
              <label className="grid gap-1 text-xs text-muted">Players (blank = {t.squadSize})<input name="limit" type="number" min={1} max={40} className={`${input} w-28`} /></label>
            </div>
            <button className="min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black">Create team</button>
          </form>
        </div>
      </section>

      <details className="border border-line p-5">
        <summary className="cursor-pointer font-display text-xl font-semibold uppercase">Tournament details</summary>
        <form action={updateTournament} className="mt-4 space-y-4" aria-label="Tournament details">
          <input type="hidden" name="id" value={t.id} />
          <TournamentFields t={t} />
          <button className="min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black">Save details</button>
        </form>
      </details>
    </div>
  )
}
