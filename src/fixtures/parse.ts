import { localToUtc } from '../lib/time'

/**
 * Reading a fixtures spreadsheet (pure; unit tested). Works with:
 *  - a team's list: Date, Time, Opponent (vs / against), Venue (ground / court / field), Round, Result
 *  - a whole tournament draw: Date, Time, Home, Away (Team 1 / Team 2), Venue… — you then choose which team is ours
 * Dates are read day-first (Australian), times as Melbourne time. A title row or two above the headings is fine.
 */

export type SheetRow = { line: number; startsAt: string; endsAt?: string | null; opponent?: string; home?: string; away?: string; venue?: string; round?: string; result?: string }
export type SheetProblem = { line: number; reason: string }
export type ParsedSheet = { kind: 'list' | 'draw'; rows: SheetRow[]; problems: SheetProblem[]; teams: string[] }
/** `possible`: a final the team plays only if results go its way (e.g. "1st v 2nd"). */
export type FixtureIn = { startsAt: string; endsAt?: string | null; opponent: string; venue?: string | null; round?: string | null; result?: string | null; possible?: boolean | null }

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const text = (v: unknown) => (v instanceof Date ? '' : String(v ?? '').replace(/\s+/g, ' ').trim())

const HEAD: Record<string, string[]> = {
  datetime: ['datetime', 'dateandtime', 'when'],
  date: ['date', 'day', 'gamedate', 'matchdate', 'fixturedate'],
  time: ['time', 'start', 'starttime', 'kickoff', 'ko', 'gametime', 'matchtime', 'starts'],
  end: ['end', 'endtime', 'finish', 'finishtime', 'ends'],
  opponent: ['opponent', 'opponents', 'opposition', 'against', 'vs', 'v', 'versus', 'opponentteam', 'playing'],
  home: ['home', 'hometeam', 'team1', 'teama', 'teamone'],
  away: ['away', 'awayteam', 'team2', 'teamb', 'teamtwo'],
  venue: ['venue', 'ground', 'location', 'field', 'pitch', 'court', 'place', 'where', 'facility', 'centre', 'center', 'park'],
  round: ['round', 'game', 'gameno', 'gamenumber', 'match', 'matchno', 'pool', 'stage', 'group', 'division', 'grade'],
  result: ['result', 'score', 'final', 'finalscore'],
}
/** A venue cell; a bare number under Court / Field / Pitch becomes "Court 2". */
export const place = (header: unknown, v: unknown) => {
  const t = text(v) || (typeof v === 'number' ? String(v) : '')
  const h = norm(header)
  return /^\d+[a-z]?$/i.test(t) && ['court', 'field', 'pitch'].includes(h) ? `${h[0].toUpperCase()}${h.slice(1)} ${t}` : t
}
const kindOf = (h: unknown) => Object.entries(HEAD).find(([, names]) => names.includes(norm(h)))?.[0]

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const ymdOk = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate()

/** A date cell → 'YYYY-MM-DD'. Excel dates arrive as JS Dates (wall-clock in UTC) or serial numbers; text is day-first. */
export function readDate(v: unknown, ref: Date): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    if (v.getUTCFullYear() < 1901) return null // a time-only cell
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) return readDate(new Date(Math.round((v - 25569) * 86_400_000)), ref)
  const s = text(v).toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1')
  if (!s) return null
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return ymdOk(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(+m[2])}-${pad(+m[3])}` : null
  const yearOf = (y: string | undefined, mo: number, d: number) => {
    if (y) return y.length === 2 ? 2000 + Number(y) : Number(y)
    // No year: the next time that date comes round (allowing for a week ago)
    const r = ref.getUTCFullYear()
    return Date.UTC(r, mo - 1, d) < ref.getTime() - 7 * 86_400_000 ? r + 1 : r
  }
  // 20 March 2027, Sat 20 Mar, March 20 2027
  const month = (w: string) => (w.length >= 3 && MONTHS.includes(w.slice(0, 3)) && 'january february march april may june july august september october november december sept'.split(' ').some((x) => x.startsWith(w)) ? MONTHS.indexOf(w.slice(0, 3)) + 1 : 0)
  for (const x of s.matchAll(/\b(\d{1,2})\s*([a-z]{3,9})\b\.?,?(?:\s*(\d{4}))?/g)) {
    const mo = month(x[2])
    if (mo) { const y = yearOf(x[3], mo, +x[1]); return ymdOk(y, mo, +x[1]) ? `${y}-${pad(mo)}-${pad(+x[1])}` : null }
  }
  for (const x of s.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2})\b,?(?:\s*(\d{4}))?/g)) {
    const mo = month(x[1])
    if (mo) { const y = yearOf(x[3], mo, +x[2]); return ymdOk(y, mo, +x[2]) ? `${y}-${pad(mo)}-${pad(+x[2])}` : null }
  }
  // 20/03/2027, 20/3/27, 20.03.2027, 20/3
  m = s.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?(?![\d:])/)
  if (m) {
    const d = +m[1], mo = +m[2], y = yearOf(m[3], mo, d)
    return ymdOk(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null
  }
  return null
}

/** A time cell → 'HH:MM' (24h). Excel times arrive as Dates on 30 Dec 1899 or fractions of a day; text like 9:30am, 9.30, 13:00. */
export function readTime(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    const h = v.getUTCHours(), mi = v.getUTCMinutes() + (v.getUTCSeconds() >= 30 ? 1 : 0)
    return v.getUTCFullYear() < 1901 || h || mi ? `${pad(h)}:${pad(mi % 60)}` : null
  }
  if (typeof v === 'number') {
    const frac = v % 1
    if (v >= 1 && frac === 0) return null
    const mins = Math.round(frac * 1440)
    return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`
  }
  const s = text(v).toLowerCase()
  const m = s.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?![\d/-])/g)
  for (const part of m ?? []) {
    const x = part.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(a|p)?/)!
    let h = +x[1]
    const mi = x[2] ? +x[2] : 0
    if (!x[2] && !x[3]) continue // a bare number isn't a time
    if (x[3] === 'p' && h < 12) h += 12
    if (x[3] === 'a' && h === 12) h = 0
    if (h < 24 && mi < 60) return `${pad(h)}:${pad(mi)}`
  }
  return null
}

/** Find the headings row (within the first 15 lines) and read every fixture under it. */
export function parseFixtureSheet(rows: unknown[][], o: { now?: Date } = {}): ParsedSheet | { error: string } {
  const ref = o.now ?? new Date()
  let head = -1
  let cols: Record<string, number[]> = {}
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const c: Record<string, number[]> = {}
    ;(rows[i] ?? []).forEach((h, j) => {
      const k = kindOf(h)
      if (k) c[k] = [...(c[k] ?? []), j]
    })
    // One date / time / team column each: the best-named (Date beats Day); venue and round columns are combined
    for (const k of ['datetime', 'date', 'time', 'end', 'opponent', 'home', 'away', 'result']) if (c[k]) c[k] = [[...c[k]].sort((a, b) => HEAD[k].indexOf(norm(rows[i][a])) - HEAD[k].indexOf(norm(rows[i][b])))[0]]
    if ((c.date || c.datetime || c.time) && (c.opponent || (c.home && c.away))) { head = i; cols = c; break }
  }
  if (head < 0) return { error: 'Couldn’t find the headings. The sheet needs a Date (or Time) column and an Opponent column, or Home and Away columns.' }
  const kind: ParsedSheet['kind'] = cols.opponent ? 'list' : 'draw'
  const cell = (r: unknown[], k: string) => (cols[k] ? r[cols[k][0]] : undefined)
  const out: SheetRow[] = []
  const problems: SheetProblem[] = []
  const teams = new Set<string>()
  for (let i = head + 1; i < rows.length; i++) {
    const r = rows[i] ?? []
    const line = i + 1
    if (!r.some((v) => text(v) || v instanceof Date || typeof v === 'number')) continue
    // The date can share a cell with the time (e.g. a "Time" column holding "Saturday 12/12 13:30")
    const dateCell = cols.date ? cell(r, 'date') : cols.datetime ? cell(r, 'datetime') : cell(r, 'time')
    const ymd = readDate(dateCell, ref)
    const hhmm = readTime(cell(r, 'time')) ?? readTime(dateCell)
    const home = text(cell(r, 'home')), away = text(cell(r, 'away')), opponent = text(cell(r, 'opponent'))
    if (kind === 'draw') { if (home) teams.add(home); if (away) teams.add(away) }
    const who = kind === 'list' ? opponent : home && away
    if (!ymd && !hhmm && !who) continue
    if (!ymd) { problems.push({ line, reason: `No date I can read (“${text(dateCell) || 'blank'}”)` }); continue }
    if (!hhmm) { problems.push({ line, reason: 'No start time' }); continue }
    if (!who) { problems.push({ line, reason: kind === 'list' ? 'No opponent' : 'Home or away team missing' }); continue }
    const startsAt = localToUtc(ymd, hhmm).toISOString()
    const endT = cols.end ? readTime(cell(r, 'end')) : null
    const endsAt = endT ? localToUtc(ymd, endT).toISOString() : null
    const venue = (cols.venue ?? []).map((j) => place(rows[head][j], r[j])).filter(Boolean)
    out.push({
      line, startsAt, endsAt: endsAt && endsAt > startsAt ? endsAt : null,
      ...(kind === 'list' ? { opponent } : { home, away }),
      venue: [...new Set(venue)].join(' · ') || undefined,
      round: (cols.round ?? []).map((j) => text(r[j])).filter(Boolean).join(' · ') || undefined,
      result: text(cell(r, 'result')) || undefined,
    })
  }
  return { kind, rows: out, problems, teams: [...teams].sort((a, b) => a.localeCompare(b)) }
}

/** The draw's team most like ours (shares the most words with our team's name, or says Rowville / Foundation). */
export function guessOurTeam(teams: string[], ours: string[]): string | null {
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !['team', 'the', 'fc', 'sc'].includes(w)))
  const want = new Set(ours.flatMap((x) => [...words(x)]))
  let best: string | null = null
  let score = 0
  for (const t of teams) {
    const w = words(t)
    const n = [...w].filter((x) => want.has(x)).length + (w.has('rowville') ? 2 : 0) + (w.has('foundation') || w.has('rfa') ? 2 : 0)
    if (n > score) { score = n; best = t }
  }
  return best
}

/** Our games from the sheet: a list as is; from a draw, the games our team plays (the other side is the opponent). */
export function fixturesFrom(sheet: Pick<ParsedSheet, 'kind' | 'rows'>, ourTeam?: string | null): FixtureIn[] {
  const fix = (r: SheetRow, opponent: string): FixtureIn => ({ startsAt: r.startsAt, endsAt: r.endsAt ?? null, opponent, venue: r.venue ?? null, round: r.round ?? null, result: r.result ?? null })
  if (sheet.kind === 'list') return sheet.rows.map((r) => fix(r, r.opponent!))
  if (!ourTeam) return []
  const n = norm(ourTeam)
  return sheet.rows.flatMap((r) => (norm(r.home) === n ? [fix(r, r.away!)] : norm(r.away) === n ? [fix(r, r.home!)] : []))
}

type Existing = FixtureIn & { id?: string | null }
const key = (f: Pick<FixtureIn, 'startsAt' | 'opponent'>) => `${new Date(f.startsAt).toISOString()}|${norm(f.opponent)}`

/**
 * Put imported fixtures into a team's list. The same game (same start and opponent) is updated, keeping its result
 * unless the file has one. `replace`: games not in the file are removed. Sorted by start.
 */
export function mergeFixtures(existing: Existing[], incoming: FixtureIn[], o: { replace?: boolean } = {}) {
  const byKey = new Map(existing.map((f) => [key(f), f]))
  const seen = new Set<string>()
  let added = 0, updated = 0
  const out: Existing[] = []
  for (const f of incoming) {
    const k = key(f)
    if (seen.has(k)) continue
    seen.add(k)
    const old = byKey.get(k)
    if (old) updated++
    else added++
    out.push({ ...(old ?? {}), ...f, result: f.result || old?.result || null })
  }
  // A confirmed game at the same time replaces the "possible final" placeholder for it.
  const confirmedAt = new Set(incoming.filter((f) => !f.possible).map((f) => f.startsAt))
  const kept = existing.filter((f) => !seen.has(key(f)) && !(f.possible && confirmedAt.has(f.startsAt)))
  const removed = o.replace ? kept.length : 0
  const fixtures = [...out, ...(o.replace ? [] : kept)].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  return { fixtures, added, updated, removed }
}

/** Limits for a saved fixture (the import form posts JSON back). */
export function cleanFixture(x: unknown): FixtureIn | null {
  if (!x || typeof x !== 'object') return null
  const f = x as Record<string, unknown>
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const iso = (v: unknown) => (typeof v === 'string' && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)
  const startsAt = iso(f.startsAt)
  const opponent = str(f.opponent, 120)
  if (!startsAt || !opponent) return null
  const endsAt = iso(f.endsAt)
  return { startsAt, opponent, endsAt: endsAt && endsAt > startsAt ? endsAt : null, venue: str(f.venue, 200), round: str(f.round, 80), result: str(f.result, 40), ...(f.possible === true ? { possible: true } : {}) }
}
