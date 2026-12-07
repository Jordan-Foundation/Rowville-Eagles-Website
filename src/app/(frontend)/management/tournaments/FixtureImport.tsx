'use client'

import { useActionState, useMemo, useState } from 'react'
import { fixturesFrom } from '@/fixtures/parse'
import { readFixtureFile, saveImportedFixtures, type ReadState } from './fixture-actions'

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black disabled:opacity-50'
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Upload a fixtures spreadsheet → check what was read (choose our team in a full draw) → add to the team page. */
export function FixtureImport({ tournament, squad, existing }: { tournament: number; squad: number; existing: number }) {
  const [state, read, reading] = useActionState<ReadState, FormData>(readFixtureFile, {})
  const [ours, setOurs] = useState<string | null>(null)
  const team = ours ?? state.guess ?? null
  const games = useMemo(() => (state.sheet ? fixturesFrom(state.sheet, team) : []), [state.sheet, team])

  return (
    <div className="space-y-4" data-fixture-import>
      <form action={read} className="flex flex-wrap items-end gap-3" aria-label="Upload fixtures" onSubmit={() => setOurs(null)}>
        <input type="hidden" name="squad" value={squad} />
        <label className="grid gap-1 text-xs text-muted">Fixtures file (Excel or .csv)<input name="file" type="file" accept=".xlsx,.xls,.csv" required className="text-sm text-ink" /></label>
        <button className={btn} disabled={reading}>{reading ? 'Reading…' : 'Read file'}</button>
      </form>
      <p className="text-xs text-muted">Upload the tournament’s games export as it comes (e.g. the Vic Futsal Cup “Games” file). It needs the date and time (one column or two) plus an <strong>Opponent</strong> column, or <strong>Home team</strong> and <strong>Away team</strong> columns. Venue, Court / Field, Group / Round and Result columns are picked up too. Title rows above the headings are fine. You check everything before it’s saved.</p>
      {state.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{state.error}</p>}

      {state.sheet && (
        <div className="space-y-3 border border-line p-4" data-preview>
          <p className="text-sm"><strong>{state.fileName}</strong> · {state.sheet.rows.length} game{state.sheet.rows.length === 1 ? '' : 's'}{state.sheet.kind === 'draw' ? ` (home and away teams${state.sheet.teams.length > 2 ? `, ${state.sheet.teams.length} teams` : ''})` : ''}</p>
          {state.sheet.kind === 'draw' && (
            <label className="grid max-w-md gap-1 text-xs text-muted">Which team in the file is this team?
              <select value={team ?? ''} onChange={(e) => setOurs(e.target.value)} className={input} name="ourTeam">
                <option value="" disabled>Choose…</option>
                {state.sheet.teams.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          {games.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th className="py-1 pr-3 font-medium">When</th><th className="py-1 pr-3 font-medium">Opponent</th><th className="py-1 pr-3 font-medium">Group / round</th><th className="py-1 pr-3 font-medium">Venue</th><th className="py-1 font-medium">Result</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {games.map((g, i) => <tr key={i} data-preview-game={g.opponent}><td className="py-1.5 pr-3 whitespace-nowrap">{when(g.startsAt)}</td><td className="py-1.5 pr-3">{g.opponent}</td><td className="py-1.5 pr-3">{g.round ?? ''}</td><td className="py-1.5 pr-3">{g.venue ?? ''}</td><td className="py-1.5">{g.result ?? ''}</td></tr>)}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted">{state.sheet.kind === 'draw' ? (team ? `${team} has no games in this file.` : 'Choose this team in the file to see its games.') : 'No games.'}</p>}
          {state.sheet.problems.length > 0 && (
            <details className="text-sm" data-problems={state.sheet.problems.length}>
              <summary className="cursor-pointer text-amber-300">{state.sheet.problems.length} row{state.sheet.problems.length === 1 ? '' : 's'} skipped (fix them in the file and upload again, or add them by hand)</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted">{state.sheet.problems.map((x) => <li key={x.line}>Row {x.line}: {x.reason}</li>)}</ul>
            </details>
          )}
          <form action={saveImportedFixtures} className="flex flex-wrap items-center gap-3" aria-label="Save fixtures">
            <input type="hidden" name="tournament" value={tournament} />
            <input type="hidden" name="squad" value={squad} />
            <input type="hidden" name="fixtures" value={JSON.stringify(games)} />
            {existing > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="replace" /> Remove this team’s {existing} existing fixture{existing === 1 ? '' : 's'} that aren’t in this file</label>}
            <button className={btn} disabled={!games.length}>Add {games.length} game{games.length === 1 ? '' : 's'} to the team page</button>
          </form>
          {existing > 0 && <p className="text-xs text-muted">A game already on the team page (same start time and opponent) is updated, not added twice, and keeps its result.</p>}
        </div>
      )}
    </div>
  )
}
