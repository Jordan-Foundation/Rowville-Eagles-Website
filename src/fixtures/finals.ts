import { localToUtc } from '../lib/time'
import { place, readDate, readTime, type FixtureIn } from './parse'

/**
 * Reading a finals sheet (pure; unit tested): one sheet for every team, e.g.
 *   Time | Team | Game | Matchup | Venue | Court | Date
 *   10:30 | U7 (both teams) | 3rd v 4th | 3rd Group A v 4th Group A | Parkville | 2 | 13/12/2026
 * Each row is matched to our teams by age group ("U13/14", "U14/15 Girls"); the games are saved as
 * possible finals (only played if the team qualifies).
 */

export type FinalRow = { line: number; label: string; game: string; matchup: string; startsAt: string; venue: string }
export type FinalsSheet = { rows: FinalRow[]; labels: string[]; problems: { line: number; reason: string }[] }
export type SquadInfo = { id: number; name: string; birthYears?: number[] | null }

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const text = (v: unknown) => (v instanceof Date ? '' : typeof v === 'number' ? String(v) : String(v ?? '').replace(/\s+/g, ' ').trim())

const HEAD: Record<string, string[]> = {
  label: ['team', 'teams', 'agegroup', 'age', 'ages', 'division', 'grade', 'category', 'squad', 'competition', 'comp', 'section'],
  game: ['game', 'round', 'stage', 'final', 'finals', 'gametype', 'type', 'fixture'],
  matchup: ['matchup', 'match', 'matchups', 'vs', 'versus', 'v', 'opponent', 'opponents', 'playing', 'who', 'details'],
  date: ['date', 'day', 'gamedate', 'matchdate'],
  time: ['time', 'start', 'starttime', 'kickoff', 'ko', 'gametime'],
  venue: ['venue', 'ground', 'location', 'court', 'field', 'pitch', 'stadium', 'where', 'centre', 'center'],
}
const kindOf = (h: unknown) => Object.entries(HEAD).find(([, names]) => names.includes(norm(h)))?.[0]

/** Age groups in a label: "U13/14" → 13, 14; "Under 9" → 9; "U7 (both teams)" → 7. */
export function ageTokens(s: string): number[] {
  const out = new Set<number>()
  for (const m of s.matchAll(/\b(?:u|under)\s*-?\s*(\d{1,2})((?:\s*[/&,+-]\s*(?:u\s*)?\d{1,2}\b)*)/gi)) {
    out.add(+m[1])
    for (const n of (m[2] ?? '').match(/\d{1,2}/g) ?? []) out.add(+n)
  }
  return [...out].sort((a, b) => a - b)
}
export const isGirls = (s: string) => /\b(girls?|female|women|womens|ladies)\b/i.test(s)

/** Our teams a finals label is for (by age group in the team's name, else its years of birth). Girls' labels only match girls' teams and the other way round. */
export function matchSquads(label: string, squads: SquadInfo[], year: number): number[] {
  const want = ageTokens(label)
  if (!want.length) return []
  const girls = isGirls(label)
  const ages = (s: SquadInfo) => {
    const a = ageTokens(s.name)
    return a.length ? a : (s.birthYears ?? []).map((y) => year - y)
  }
  const hits = squads.filter((s) => isGirls(s.name) === girls).map((s) => ({ s, a: ages(s) })).filter((x) => x.a.some((n) => want.includes(n)))
  const exact = hits.filter((x) => x.a.length === want.length && x.a.every((n) => want.includes(n)))
  return (exact.length ? exact : hits).map((x) => x.s.id)
}

/** Read the sheet. `date` is used when a row has no date of its own (e.g. the tournament's last day). */
export function parseFinalsSheet(rows: unknown[][], o: { now?: Date; date?: string | null } = {}): FinalsSheet | { error: string } {
  const ref = o.now ?? new Date()
  let head = -1
  let cols: Record<string, number[]> = {}
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const c: Record<string, number[]> = {}
    ;(rows[i] ?? []).forEach((h, j) => {
      const k = kindOf(h)
      if (k && !(k !== 'venue' && c[k])) c[k] = [...(c[k] ?? []), j]
    })
    if (c.label && c.time) { head = i; cols = c; break }
  }
  if (head < 0) return { error: 'Couldn’t find the headings. The finals sheet needs a Team (or Age group) column and a Time column.' }
  const cell = (r: unknown[], k: string) => (cols[k] ? r[cols[k][0]] : undefined)
  const out: FinalRow[] = []
  const problems: FinalsSheet['problems'] = []
  let lastLabel = '', lastDate: string | null = null
  for (let i = head + 1; i < rows.length; i++) {
    const r = rows[i] ?? []
    const line = i + 1
    if (!r.some((v) => text(v) || v instanceof Date)) continue
    // A blank Team / Date cell under a filled one (merged cells) carries on from the row above
    const label = text(cell(r, 'label')) || lastLabel
    const dateCell = cell(r, 'date')
    const ymd = readDate(dateCell, ref) ?? readDate(cell(r, 'time'), ref) ?? lastDate ?? o.date ?? null
    const hhmm = readTime(cell(r, 'time'))
    lastLabel = label
    if (ymd) lastDate = readDate(dateCell, ref) ?? lastDate
    if (!label) { problems.push({ line, reason: 'No team / age group' }); continue }
    if (!hhmm) { problems.push({ line, reason: `No start time (${label})` }); continue }
    if (!ymd) { problems.push({ line, reason: `No date (${label})` }); continue }
    const venue = (cols.venue ?? []).map((j) => place(rows[head][j], r[j])).filter(Boolean)
    out.push({
      line, label,
      game: text(cell(r, 'game')),
      matchup: text(cell(r, 'matchup')),
      startsAt: localToUtc(ymd, hhmm).toISOString(),
      venue: [...new Set(venue)].join(' · '),
    })
  }
  return { rows: out, labels: [...new Set(out.map((r) => r.label))], problems }
}

/** A finals row as a team's possible fixture: the matchup ("1st v 2nd") stands in for the opponent until the team knows. */
export function finalFixture(r: Pick<FinalRow, 'game' | 'matchup' | 'startsAt' | 'venue'>): FixtureIn {
  return { startsAt: r.startsAt, opponent: (r.matchup || r.game || 'To be decided').slice(0, 120), round: (r.game || 'Final').slice(0, 80), venue: r.venue || null, possible: true }
}

/**
 * A team's fixtures after a finals upload: the team's earlier possible finals are replaced by the new ones;
 * confirmed games stay, and a new final at the same time as a confirmed game is left out.
 */
export function withFinals<T extends FixtureIn>(existing: T[], finals: FixtureIn[]) {
  const kept = existing.filter((f) => !f.possible)
  const taken = new Set(kept.map((f) => new Date(f.startsAt).toISOString()))
  const seen = new Set<string>()
  const added = finals.filter((f) => {
    const k = `${new Date(f.startsAt).toISOString()}|${norm(f.opponent)}`
    if (taken.has(new Date(f.startsAt).toISOString()) || seen.has(k)) return false
    seen.add(k)
    return true
  })
  return {
    fixtures: [...kept, ...added].sort((a, b) => a.startsAt.localeCompare(b.startsAt)) as (T | FixtureIn)[],
    added: added.length,
    replaced: existing.length - kept.length,
  }
}

/** "We're in": the final becomes a normal game (with the real opponent if known); other possible finals at the same time go. */
export function confirmFinal<T extends FixtureIn & { id?: string | null }>(fixtures: T[], id: string, opponent?: string | null): T[] {
  const f = fixtures.find((x) => x.id === id)
  if (!f) return fixtures
  const at = new Date(f.startsAt).getTime()
  return fixtures
    .filter((x) => x.id === id || !(x.possible && new Date(x.startsAt).getTime() === at))
    .map((x) => (x.id === id ? { ...x, possible: false, opponent: opponent?.trim() ? opponent.trim().slice(0, 120) : x.opponent } : x))
}
