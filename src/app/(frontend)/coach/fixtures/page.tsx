import Link from 'next/link'
import type { Metadata } from 'next'
import { requireCoach } from '@/academy/portal'
import { payload } from '@/lib/payload'
import { siteBase } from '@/lib/seo'
import { calendarFeeds, calendarToken, fixtureRows, followedTeams, foundationTeams } from '@/fixtures/calendar'
import { CalendarLinks } from '@/components/CalendarLinks'
import { FixtureList } from '@/components/fixtures/FixtureList'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Fixtures', robots: { index: false } }

/** A coach's teams' games, and every Foundation team's games. */
export default async function CoachFixtures({ searchParams }: { searchParams: Promise<{ show?: string; past?: string }> }) {
  const { user } = await requireCoach('/coach/fixtures')
  const sp = await searchParams
  const all = sp.show === 'all'
  const p = await payload()
  const mineTeams = await followedTeams(p, user)
  const mine = new Set(mineTeams.map((t) => t.id))
  const teams = all ? await foundationTeams(p) : mineTeams
  const from = sp.past ? undefined : new Date(Date.now() - 6 * 3_600_000)
  const rows = fixtureRows(teams, { from })
  const feeds = calendarFeeds(siteBase(), await calendarToken(p, user.id))
  const tab = (on: boolean) => `border px-4 py-2 text-sm ${on ? 'border-white text-ink' : 'border-line text-muted hover:text-ink'}`
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-4xl font-semibold uppercase tracking-tight sm:text-5xl">Fixtures</h1>
        <p className="mt-3 max-w-2xl text-muted">{all ? 'Every Foundation Academy team’s games. Your teams are highlighted.' : 'Games for the teams you coach (and your own children’s teams).'}</p>
      </div>
      <nav aria-label="Whose fixtures" className="flex flex-wrap gap-2">
        <Link href="/coach/fixtures" aria-current={!all ? 'page' : undefined} className={tab(!all)}>My teams</Link>
        <Link href="/coach/fixtures?show=all" aria-current={all ? 'page' : undefined} className={tab(all)} data-show-all>All Foundation teams</Link>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-4">
          <FixtureList rows={rows} mine={all ? mine : undefined} showEvent teamHref={(r) => `/teams/${r.team.slug}#fixtures`} empty={all ? 'No Foundation fixtures yet.' : mineTeams.length ? 'No games coming up for your teams.' : 'You’re not listed as a coach on any team yet.'} />
          {!sp.past && <p className="text-sm"><Link href={`/coach/fixtures?${all ? 'show=all&' : ''}past=1`} className="underline">Show finished games too</Link></p>}
        </div>
        <aside className="space-y-6 self-start border border-line p-4">
          <CalendarLinks feed={feeds.mine} tone="management" label="My teams in my calendar" />
          <CalendarLinks feed={feeds.foundation} tone="management" label="All Foundation fixtures in my calendar" note="Every Foundation team’s games. It updates itself." />
        </aside>
      </div>
    </div>
  )
}
