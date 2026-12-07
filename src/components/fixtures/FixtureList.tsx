import Link from 'next/link'
import type { ReactNode } from 'react'
import { PossibleBadge } from './PossibleBadge'
import { formatDate } from '@/lib/payload'
import type { FixtureRow } from '@/fixtures/calendar'

const dayKey = (iso: string) => formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const time = (iso: string) => formatDate(iso, { hour: 'numeric', minute: '2-digit' })

/** Fixtures grouped by day: time, team, opponent, round, venue and result. `mine` highlights the viewer's own teams; `tools` adds buttons to a game. */
export function FixtureList({ rows, mine, teamHref, showEvent = false, empty = 'No fixtures yet.', tools }: { rows: FixtureRow[]; mine?: Set<number>; teamHref?: (r: FixtureRow) => string; showEvent?: boolean; empty?: string; tools?: (r: FixtureRow) => ReactNode }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>
  const days: { day: string; rows: FixtureRow[] }[] = []
  for (const r of rows) {
    const d = dayKey(r.startsAt)
    if (days.at(-1)?.day === d) days.at(-1)!.rows.push(r)
    else days.push({ day: d, rows: [r] })
  }
  return (
    <div className="space-y-5" data-fixture-list>
      {days.map((d) => (
        <section key={d.day} aria-label={d.day}>
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{d.day}</h3>
          <ul className="mt-2 divide-y divide-line border border-line">
            {d.rows.map((r) => { const extra = tools?.(r); return (
              <li key={r.key} data-fixture={`${r.team.name} vs ${r.opponent}`} data-possible-final={r.possible ? '' : undefined} className={`grid gap-1 px-3 py-2 text-sm sm:grid-cols-[6rem_minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-center sm:gap-3 ${mine?.has(r.team.id) ? 'bg-white/5' : ''}`}>
                <span className="font-semibold">{time(r.startsAt)}{r.endsAt ? `–${time(r.endsAt)}` : ''}</span>
                <span className="truncate">{teamHref ? <Link href={teamHref(r)} className="underline">{r.team.name}</Link> : r.team.name}{showEvent && r.team.event ? <span className="block truncate text-xs text-muted">{r.team.event}</span> : null}{mine?.has(r.team.id) ? <span className="block text-xs font-semibold text-emerald-300">Your team</span> : null}</span>
                <span className="min-w-0">
                  {r.possible ? <><strong>{r.round || 'Final'}</strong><span className="text-muted"> · {r.opponent}</span> <PossibleBadge /></> : <>vs <strong>{r.opponent}</strong>{r.round ? <span className="text-muted"> · {r.round}</span> : null}</>}
                  {r.venue ? <span className="block text-xs text-muted">{r.venue}</span> : null}
                </span>
                <span>{r.result ? <span className="border border-line px-2 py-0.5 text-xs font-semibold">{r.result}</span> : null}</span>
                {extra ? <div className="sm:col-span-4 sm:pl-[6.75rem]">{extra}</div> : null}
              </li>
            ) })}
          </ul>
        </section>
      ))}
    </div>
  )
}
