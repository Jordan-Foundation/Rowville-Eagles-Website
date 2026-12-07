import Link from 'next/link'
import { payload, formatDate } from '@/lib/payload'
import { formatAUD } from '@/lib/format'
import { loadYear } from '@/academy/terms/term-setup-service'

const short = (iso?: string | null) => (iso ? formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' }) : '—')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const STEPS = [['dates', 'Dates'], ['groups', 'Age groups & prices'], ['times', 'Training times'], ['coaches', 'Coaches'], ['open', 'Open bookings']] as const
const ANNOUNCE: Record<string, string> = { 'needs-approval': 'Waiting for approval', scheduled: 'Ready', sending: 'Sending', sent: 'Sent', cancelled: 'Not sending' }

/** Management → Term setup → Whole year: the year's terms side by side, and the full-year program. */
export async function YearView({ year, now }: { year: number; now: Date }) {
  const { rows, fullYear } = await loadYear(await payload(), year, now)
  if (!rows.length) return <p className="border border-line p-5 text-sm">No {year} terms yet. Add them in <Link href="/management/yearly-setup" className="underline">Yearly setup</Link>.</p>
  return (
    <div className="space-y-8" data-year={year}>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {rows.map(({ term, program, groups, slots, steps, paid, places, announcement }) => {
          const done = STEPS.filter(([id]) => steps[id].done).length
          const active = slots.filter((s) => s.active !== false).length
          const isOpen = program?.status === 'open' || program?.status === 'full'
          return (
            <article key={term.id} className="flex flex-col gap-3 border border-line p-4" data-year-term={term.name}>
              <div>
                <h2 className="font-display text-xl font-semibold uppercase">{term.name}</h2>
                <p className="text-sm text-muted">{short(term.startDate)} – {short(term.endDate)}</p>
              </div>
              <p className={`text-sm font-semibold ${done === STEPS.length ? 'text-emerald-300' : ''}`} data-year-done={done}>{done === STEPS.length ? 'All set' : `${done} of ${STEPS.length} steps done`}</p>
              <ul className="space-y-1 text-sm">
                {STEPS.map(([id, title]) => (
                  <li key={id} className="flex gap-2" data-year-step={id} data-done={steps[id].done ? 'yes' : 'no'}>
                    <span aria-hidden className={steps[id].done ? 'text-emerald-300' : 'text-muted'}>{steps[id].done ? '✓' : '○'}</span>
                    <span><span className="sr-only">{steps[id].done ? 'Done: ' : 'To do: '}</span>{title} <span className="text-muted">· {steps[id].summary}</span></span>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line pt-3 text-sm">
                <dt className="text-muted">A week</dt>
                <dd>{!program ? '—' : (program.perWeek ?? '1-2') === '1' ? '1 session' : '1 or 2 sessions'}</dd>
                <dt className="text-muted">Prices</dt>
                <dd>{groups.length ? <ul>{groups.map((g) => <li key={g.key}>{g.label} {g.price1 == null ? '—' : formatAUD(g.price1)}{(program?.perWeek ?? '1-2') !== '1' && g.price2 != null ? ` / ${formatAUD(g.price2)}` : ''}</li>)}</ul> : '—'}</dd>
                <dt className="text-muted">Times</dt>
                <dd>{active}</dd>
                <dt className="text-muted">Booked</dt>
                <dd data-year-booked>{paid}{places ? ` of ${places} places` : ''}</dd>
                <dt className="text-muted">Opens</dt>
                <dd>{!program ? '—' : isOpen ? 'Open now' : program.status === 'closed' ? 'Closed' : program.autoOpen !== false && program.opensAt ? short(program.opensAt) : 'Not set'}</dd>
                <dt className="text-muted">Families told</dt>
                <dd data-year-announce>{announcement ? `${ANNOUNCE[announcement.status] ?? announcement.status}${announcement.sentAt ? ` ${short(announcement.sentAt)}` : ''}` : 'Not written'}</dd>
              </dl>
              <Link href={`/management/guide?term=${term.id}`} className="mt-auto text-sm underline">Set up {term.name} →</Link>
            </article>
          )
        })}
      </div>
      {groupsNote(rows)}
      <section className="space-y-3 border border-line p-5" aria-labelledby="fy-h" data-full-year>
        <h2 id="fy-h" className="font-display text-2xl font-semibold uppercase">Full year</h2>
        {!fullYear ? (
          <p className="text-sm text-muted">No full-year program for {year} yet — <Link href="/management/yearly-setup" className="underline">Yearly setup</Link> creates it when the year is published.</p>
        ) : (
          <>
            <p className="text-sm">
              {fullYear.title} · {fullYear.status === 'open' ? 'taking bookings' : fullYear.status} · {fullYear.discountPct}% off · <span data-fy-players>{plural(fullYear.players, 'player')}</span>. 2 sessions a week in Terms 1 & 4, 1 a week in Terms 2 & 3; families choose each later term’s day(s) 4 weeks before it starts.
            </p>
            {fullYear.later.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="text-left text-xs text-muted"><tr><th className="py-1 pr-3 font-medium">Term</th><th className="py-1 pr-3 font-medium">Picks open</th><th className="py-1 pr-3 font-medium">Still to pick</th><th className="py-1 font-medium">For you to place</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {fullYear.later.map((l) => (
                      <tr key={l.term} data-fy-term={l.term}>
                        <td className="py-2 pr-3">{l.term}</td>
                        <td className="py-2 pr-3">{short(l.opens)}</td>
                        <td className="py-2 pr-3" data-fy-waiting>{l.waiting}</td>
                        <td className="py-2" data-fy-to-place>{l.toPlace ? <Link href="/management/academy/terms" className="underline">{l.toPlace}</Link> : 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}

/** Age groups that differ from one term to the next (a new group, or one dropped) — worth a second look. */
function groupsNote(rows: { term: { name: string }; groups: { label: string }[] }[]) {
  const notes: string[] = []
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]]
    if (!a.groups.length || !b.groups.length) continue
    const added = b.groups.filter((g) => !a.groups.some((x) => x.label === g.label)).map((g) => g.label)
    const dropped = a.groups.filter((g) => !b.groups.some((x) => x.label === g.label)).map((g) => g.label)
    if (added.length || dropped.length) notes.push(`${b.term.name}: ${[added.length ? `new ${added.join(', ')}` : '', dropped.length ? `no ${dropped.join(', ')}` : ''].filter(Boolean).join('; ')} (compared with ${a.term.name}).`)
  }
  return notes.length ? <ul className="space-y-1 border-l-2 border-amber-400 pl-3 text-sm" data-year-notes>{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null
}
