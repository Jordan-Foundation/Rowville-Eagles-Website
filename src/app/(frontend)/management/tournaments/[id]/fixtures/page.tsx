import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireManagement } from '@/lib/management'
import { payload } from '@/lib/payload'
import { siteBase } from '@/lib/seo'
import { calendarFeeds, calendarToken, fixtureRows } from '@/fixtures/calendar'
import type { Team } from '@/payload-types'
import { CalendarLinks } from '@/components/CalendarLinks'
import { FixtureList } from '@/components/fixtures/FixtureList'
import { loadTournament, relId, whenText } from '../../data'
import { fixturesPath, teamPath, tournamentPath } from '../../paths'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Tournament fixtures', robots: { index: false } }

/** Every team's games at one tournament, together. */
export default async function TournamentFixtures({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ team?: string; past?: string }> }) {
  const { id } = await params
  const me = await requireManagement(fixturesPath(id))
  const sp = await searchParams
  const p = await payload()
  const data = await loadTournament(p, Number(id))
  if (!data) notFound()
  const { t, teams: squads } = data
  const teamIds = squads.map((s) => relId(s.team)).filter((x): x is number => Boolean(x))
  const { docs } = teamIds.length ? await p.find({ collection: 'teams', where: { id: { in: teamIds } }, depth: 0, limit: 200, overrideAccess: true, pagination: false }) : { docs: [] }
  const teams = docs as Team[]
  const squadOf = (teamId: number) => squads.find((s) => relId(s.team) === teamId)
  const only = sp.team ? Number(sp.team) : null
  const all = fixtureRows(only ? teams.filter((x) => squadOf(x.id)?.id === only) : teams)
  const rows = sp.past ? all : all.filter((r) => Date.parse(r.endsAt ?? r.startsAt) > Date.now() - 6 * 3_600_000)
  const without = squads.filter((s) => !(teams.find((x) => x.id === relId(s.team))?.fixtures ?? []).length)
  const feeds = calendarFeeds(siteBase(), await calendarToken(p, me.id))
  const q = (o: { team?: number | null; past?: boolean }) => {
    const u = new URLSearchParams()
    if (o.team) u.set('team', String(o.team))
    if (o.past) u.set('past', '1')
    return `${fixturesPath(t.id)}${u.size ? `?${u}` : ''}`
  }

  return (
    <div className="max-w-5xl space-y-8 pb-16">
      <header>
        <p><Link href={tournamentPath(t.id)} className="text-sm text-muted underline">← {t.name}</Link></p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">Fixtures</h1>
        <p className="mt-1 text-sm text-muted">{t.name} · {whenText(t)} · {all.length} game{all.length === 1 ? '' : 's'} across {squads.length} team{squads.length === 1 ? '' : 's'}</p>
      </header>

      <nav aria-label="Filter by team" className="flex flex-wrap gap-2 text-xs">
        <Link href={q({ past: Boolean(sp.past) })} aria-current={!only ? 'page' : undefined} className={`border px-3 py-1.5 ${!only ? 'border-white text-ink' : 'border-line text-muted hover:text-ink'}`}>All teams</Link>
        {squads.map((s) => <Link key={s.id} href={q({ team: s.id, past: Boolean(sp.past) })} aria-current={only === s.id ? 'page' : undefined} className={`border px-3 py-1.5 ${only === s.id ? 'border-white text-ink' : 'border-line text-muted hover:text-ink'}`}>{s.name}</Link>)}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-4">
          <FixtureList rows={rows} teamHref={(r) => teamPath(t.id, squadOf(r.team.id)?.id ?? 0, 'fixtures')} empty={all.length ? 'No games still to play.' : 'No fixtures yet. Open a team’s Fixtures tab to upload them from Excel.'} />
          {all.length > rows.length && <p className="text-sm"><Link href={q({ team: only, past: true })} className="underline">Show finished games too ({all.length - rows.length})</Link></p>}
        </div>
        <aside className="space-y-5 self-start">
          {without.length > 0 && (
            <div className="border border-line p-4 text-sm" data-no-fixtures>
              <p className="font-semibold">No fixtures yet</p>
              <ul className="mt-2 space-y-1">{without.map((s) => <li key={s.id}><Link href={teamPath(t.id, s.id, 'fixtures')} className="underline">{s.name}</Link></li>)}</ul>
            </div>
          )}
          <div className="border border-line p-4">
            <CalendarLinks feed={feeds.foundation} tone="management" label="All Foundation fixtures in your calendar" note="Every Foundation team’s games, at every tournament. It updates itself. The link is just for you." />
          </div>
        </aside>
      </div>
    </div>
  )
}
