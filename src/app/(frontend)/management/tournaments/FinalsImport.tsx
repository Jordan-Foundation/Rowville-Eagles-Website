'use client'

import { useActionState, useMemo, useState } from 'react'
import { finalFixture } from '@/fixtures/finals'
import { readFinalsFile, saveFinals, type FinalsState } from './fixture-actions'

const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black disabled:opacity-50'
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Upload one finals sheet for every team → check which team each age group goes to → save as possible finals. */
export function FinalsImport({ tournament }: { tournament: number }) {
  const [state, read, reading] = useActionState<FinalsState, FormData>(readFinalsFile, {})
  // label → ticked teams: the automatic match until changed (starts again when a new file is read)
  const [edits, setEdits] = useState<{ for: FinalsState; picked: Record<string, number[]> } | null>(null)
  const picked = useMemo(() => (edits?.for === state ? edits.picked : Object.fromEntries((state.matches ?? []).map((m) => [m.label, m.squads]))), [edits, state])
  const squads = state.squads ?? []
  const plan = useMemo(() => {
    const out = new Map<number, ReturnType<typeof finalFixture>[]>()
    for (const r of state.sheet?.rows ?? []) for (const id of picked[r.label] ?? []) out.set(id, [...(out.get(id) ?? []), finalFixture(r)])
    return [...out].map(([squad, games]) => ({ squad, games }))
  }, [state.sheet, picked])
  const games = plan.reduce((n, x) => n + x.games.length, 0)
  const unmatched = (state.matches ?? []).filter((m) => !(picked[m.label] ?? []).length)
  const replacing = squads.filter((s) => s.possible && plan.some((x) => x.squad === s.id))
  const toggle = (label: string, id: number, on: boolean) => setEdits({ for: state, picked: { ...picked, [label]: on ? [...(picked[label] ?? []), id] : (picked[label] ?? []).filter((x) => x !== id) } })

  return (
    <div className="space-y-4" data-finals-import>
      <form action={read} className="flex flex-wrap items-end gap-3" aria-label="Upload finals">
        <input type="hidden" name="tournament" value={tournament} />
        <label className="grid gap-1 text-xs text-muted">Finals file (Excel or .csv)<input name="file" type="file" accept=".xlsx,.xls,.csv" required className="text-sm text-ink" /></label>
        <button className={btn} disabled={reading}>{reading ? 'Reading…' : 'Read file'}</button>
      </form>
      <p className="text-xs text-muted">One sheet with every team’s finals. It needs a <strong>Team</strong> (or Age group) column and a <strong>Time</strong> column; Game, Matchup, Venue, Court and Date are picked up too. Each row is matched to our teams by age group (e.g. “U13/14”, “U14/15 Girls”, “U7 (both teams)”), and you can change the match before saving. The games show as <strong>possible finals</strong> until you confirm them.</p>
      {state.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{state.error}</p>}

      {state.sheet && (
        <div className="space-y-4 border border-line p-4" data-finals-preview>
          <p className="text-sm"><strong>{state.fileName}</strong> · {state.sheet.rows.length} game{state.sheet.rows.length === 1 ? '' : 's'} for {state.sheet.labels.length} age group{state.sheet.labels.length === 1 ? '' : 's'}</p>
          {(state.matches ?? []).map((m) => {
            const rows = state.sheet!.rows.filter((r) => r.label === m.label)
            const ticked = picked[m.label] ?? []
            return (
              <fieldset key={m.label} className="border border-line p-3" data-finals-label={m.label}>
                <legend className="px-1 text-sm font-semibold">{m.label} <span className="font-normal text-muted">· {rows.length} game{rows.length === 1 ? '' : 's'}</span></legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span className="text-xs text-muted">Our team(s):</span>
                  {squads.map((s) => (
                    <label key={s.id} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={ticked.includes(s.id)} onChange={(e) => toggle(m.label, s.id, e.target.checked)} data-squad={s.name} /> {s.name}
                    </label>
                  ))}
                </div>
                {!ticked.length && <p className="mt-1 text-xs text-amber-300">No team matched. Tick our team for {m.label}, or leave it blank to skip these games.</p>}
                <table className="mt-2 w-full text-sm">
                  <tbody className="divide-y divide-line">
                    {rows.map((r) => <tr key={r.line} data-finals-game={`${m.label} ${r.game}`}><td className="py-1 pr-3 whitespace-nowrap">{when(r.startsAt)}</td><td className="py-1 pr-3 font-semibold">{r.game || 'Final'}</td><td className="py-1 pr-3">{r.matchup}</td><td className="py-1 text-muted">{r.venue}</td></tr>)}
                  </tbody>
                </table>
              </fieldset>
            )
          })}
          {state.sheet.problems.length > 0 && (
            <details className="text-sm" data-problems={state.sheet.problems.length}>
              <summary className="cursor-pointer text-amber-300">{state.sheet.problems.length} row{state.sheet.problems.length === 1 ? '' : 's'} skipped</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted">{state.sheet.problems.map((x) => <li key={x.line}>Row {x.line}: {x.reason}</li>)}</ul>
            </details>
          )}
          <form action={saveFinals} className="space-y-2" aria-label="Save finals">
            <input type="hidden" name="tournament" value={tournament} />
            <input type="hidden" name="plan" value={JSON.stringify(plan)} />
            {replacing.length > 0 && <p className="text-xs text-muted">This replaces the possible finals already saved for {replacing.map((s) => s.name).join(', ')}. Games you’ve confirmed stay.</p>}
            {unmatched.length > 0 && <p className="text-xs text-amber-300">Not saved (no team ticked): {unmatched.map((m) => m.label).join(', ')}.</p>}
            <button className={btn} disabled={!games}>Save {games} possible final{games === 1 ? '' : 's'} to {plan.length} team{plan.length === 1 ? '' : 's'}</button>
          </form>
        </div>
      )}
    </div>
  )
}
