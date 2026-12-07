import Link from 'next/link'
import type { Metadata } from 'next'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { squadCounts, squadLimit } from '@/tournaments/service'
import type { RfaTournament, TournamentInvite, TournamentSquad } from '@/payload-types'
import { undecidedInterest } from '@/lib/attention'
import { isPast, relId, whenText } from './data'
import { tournamentPath, tournamentsPath } from './paths'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Tournament teams', robots: { index: false } }

const q = { overrideAccess: true, depth: 0, pagination: false } as const

/** Tournament teams: a card per tournament → its teams → each team's players, invites and team page. */
export default async function TournamentsPage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  await requireManagement(tournamentsPath)
  const sp = await searchParams
  const p = await payload()
  const { docs: list } = await p.find({ ...q, collection: 'rfa-tournaments', sort: '-startDate', limit: 200 })
  const ids = list.map((t) => t.id)
  const [{ docs: teams }, { docs: invites }, interest] = await Promise.all([
    ids.length ? p.find({ ...q, collection: 'tournament-squads', where: { tournament: { in: ids }, removedAt: { exists: false } }, limit: 2000, select: { tournament: true, name: true, limit: true } }) : Promise.resolve({ docs: [] }),
    ids.length ? p.find({ ...q, collection: 'tournament-invites', where: { tournament: { in: ids } }, limit: 20000, select: { tournament: true, status: true } }) : Promise.resolve({ docs: [] }),
    undecidedInterest(p, 'tournament').catch(() => 0),
  ])
  const upcoming = list.filter((t) => !isPast(t)).reverse()
  const past = list.filter((t) => isPast(t))
  const card = (t: RfaTournament) => {
    const ts = (teams as TournamentSquad[]).filter((s) => relId(s.tournament) === t.id)
    const c = squadCounts((invites as TournamentInvite[]).filter((i) => relId(i.tournament) === t.id))
    const places = ts.reduce((n, s) => n + squadLimit(t, s), 0)
    return (
      <li key={t.id}>
        <Link href={tournamentPath(t.id)} className="flex h-full flex-col justify-between gap-4 border border-line p-5 hover:border-white" data-tournament={t.name}>
          <span>
            <span className="block font-display text-2xl font-semibold uppercase leading-tight">{t.name}</span>
            <span className="mt-1 block text-sm text-muted">{whenText(t)}{t.venue ? ` · ${t.venue}` : ''}</span>
          </span>
          <span className="grid gap-1 text-sm">
            <span data-team-count={ts.length}>{ts.length ? `${ts.length} team${ts.length === 1 ? '' : 's'}` : 'No teams yet'}{ts.length ? ` · ${c.paid} of ${places} places confirmed` : ''}</span>
            {(c.noResponse > 0 || c.accepted - c.paid > 0) && <span className="text-xs text-muted">{c.noResponse ? `${c.noResponse} waiting for a reply` : ''}{c.noResponse && c.accepted - c.paid ? ' · ' : ''}{c.accepted - c.paid ? `${c.accepted - c.paid} still to pay` : ''}</span>}
            {!isPast(t) && <span className="text-xs text-muted">RSVP by {formatDate(t.rsvpDeadline, { day: 'numeric', month: 'short' })}</span>}
          </span>
        </Link>
      </li>
    )
  }
  return (
    <div className="max-w-5xl space-y-10 pb-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold uppercase">Tournament teams</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">Open a tournament to see its teams. Each team has its players, invites, join link and team page in one place.</p>
        </div>
        <Link href={`${tournamentsPath}/new`} className="inline-flex min-h-11 items-center bg-white px-5 text-xs font-semibold uppercase tracking-[0.12em] text-black">New tournament</Link>
      </header>
      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}
      {interest > 0 && (
        <p className="border border-line p-3 text-sm" data-interest={interest}>
          {interest} tournament expression{interest === 1 ? '' : 's'} of interest waiting for a decision. <Link href="/management/selections/trialists?program=rfa" className="underline">Review them</Link>
        </p>
      )}
      <section className="space-y-3" aria-label="Upcoming tournaments">
        <h2 className="font-display text-xl font-semibold uppercase">Coming up</h2>
        {upcoming.length ? <ul className="grid gap-3 sm:grid-cols-2">{upcoming.map(card)}</ul> : <p className="text-sm text-muted">No tournaments coming up. <Link href={`${tournamentsPath}/new`} className="underline">Create one</Link>.</p>}
      </section>
      {past.length > 0 && (
        <details className="space-y-3">
          <summary className="cursor-pointer font-display text-xl font-semibold uppercase">Past tournaments ({past.length})</summary>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2" aria-label="Past tournaments">{past.map(card)}</ul>
        </details>
      )}
      <p className="text-sm text-muted">Same child listed twice? <Link href="/management/players/duplicates" className="underline">Possible duplicate players</Link></p>
    </div>
  )
}
