'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { readSheet } from '@/selections/read-sheet'
import { cleanFixture, guessOurTeam, mergeFixtures, parseFixtureSheet, type ParsedSheet } from '@/fixtures/parse'
import type { RfaTournament, Team, TournamentSquad } from '@/payload-types'
import { teamPath, tournamentPath } from './paths'

export type ReadState = { error?: string; fileName?: string; sheet?: ParsedSheet; guess?: string | null }

const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))

/** Step 1: read the uploaded sheet and show what's in it (nothing is saved yet). */
export async function readFixtureFile(_prev: ReadState, fd: FormData): Promise<ReadState> {
  if (!(await managementOrNull())) return { error: 'Management only.' }
  const f = fd.get('file')
  if (!(f instanceof File) || !f.size) return { error: 'Choose the fixtures file (Excel or .csv).' }
  if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return { error: 'That isn’t an Excel (.xlsx or .xls) or .csv file.' }
  if (f.size > 3_000_000) return { error: 'That file is too big for a fixtures list.' }
  let rows: unknown[][]
  try {
    rows = await readSheet({ name: f.name, data: Buffer.from(await f.arrayBuffer()) }, { keepLines: true })
  } catch {
    return { error: 'That file couldn’t be read. Try saving it again as .xlsx or .csv.' }
  }
  const p = await payload()
  const squad = (await p.findByID({ collection: 'tournament-squads', id: Number(fd.get('squad')), depth: 0, overrideAccess: true, disableErrors: true })) as TournamentSquad | null
  const t = squad ? ((await p.findByID({ collection: 'rfa-tournaments', id: rel(squad.tournament)!, depth: 0, overrideAccess: true, disableErrors: true })) as RfaTournament | null) : null
  // Dates without a year (e.g. "Saturday 12/12") are taken as the ones at or after the tournament
  const sheet = parseFixtureSheet(rows, { now: t?.startDate ? new Date(t.startDate) : new Date() })
  if ('error' in sheet) return { error: sheet.error, fileName: f.name }
  if (!sheet.rows.length) return { error: `No games found under the headings${sheet.problems.length ? ` (${sheet.problems.length} row${sheet.problems.length === 1 ? '' : 's'} couldn’t be read)` : ''}.`, fileName: f.name }
  return { fileName: f.name, sheet, guess: sheet.kind === 'draw' ? guessOurTeam(sheet.teams, [squad?.name ?? '']) : null }
}

/** Step 2: save the games chosen in the preview to the team page. */
export async function saveImportedFixtures(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const sid = Number(fd.get('squad'))
  const back = teamPath(tid, sid, 'fixtures')
  const go = (kind: 'done' | 'error', msg: string): never => redirect(`${back}&${kind}=${encodeURIComponent(msg)}`)
  if (!(await managementOrNull())) go('error', 'Management only.')
  let list: unknown[] = []
  try { list = JSON.parse(String(fd.get('fixtures') ?? '[]')) } catch { go('error', 'Something went wrong reading the games. Upload the file again.') }
  const incoming = (Array.isArray(list) ? list.slice(0, 300) : []).map(cleanFixture).filter((x) => x !== null)
  if (!incoming.length) go('error', 'No games to add. Choose our team in the file, or check the file has dates, times and opponents.')
  const p = await payload()
  const squad = (await p.findByID({ collection: 'tournament-squads', id: sid, depth: 0, overrideAccess: true })) as TournamentSquad
  const { ensureTournamentTeam } = await import('@/tournaments/service')
  const teamId = rel(squad.team) ?? (await ensureTournamentTeam(p, sid))
  const team = (await p.findByID({ collection: 'teams', id: teamId, depth: 0, overrideAccess: true })) as Team
  const r = mergeFixtures((team.fixtures ?? []) as never, incoming, { replace: fd.get('replace') === 'on' })
  await p.update({ collection: 'teams', id: teamId, overrideAccess: true, data: { fixtures: r.fixtures as Team['fixtures'], sections: { ...(team.sections ?? {}), fixtures: true } } })
  revalidatePath(tournamentPath(tid), 'layout')
  revalidatePath(`/teams/${team.slug}`)
  go('done', [`${r.added} game${r.added === 1 ? '' : 's'} added`, r.updated && `${r.updated} updated`, r.removed && `${r.removed} removed`].filter(Boolean).join(', ') + '. Families see them on the team page.')
}

// ── Finals: one sheet for every team, saved as possible finals ──────────────

export type FinalsState = {
  error?: string
  fileName?: string
  sheet?: import('@/fixtures/finals').FinalsSheet
  /** Each label in the sheet and the teams it was matched to (the person can change these). */
  matches?: { label: string; squads: number[] }[]
  squads?: { id: number; name: string; possible: number }[]
}

/** Step 1: read the finals sheet and match each age group to our teams (nothing is saved yet). */
export async function readFinalsFile(_prev: FinalsState, fd: FormData): Promise<FinalsState> {
  if (!(await managementOrNull())) return { error: 'Management only.' }
  const f = fd.get('file')
  if (!(f instanceof File) || !f.size) return { error: 'Choose the finals file (Excel or .csv).' }
  if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return { error: 'That isn’t an Excel (.xlsx or .xls) or .csv file.' }
  if (f.size > 3_000_000) return { error: 'That file is too big for a finals list.' }
  let rows: unknown[][]
  try {
    rows = await readSheet({ name: f.name, data: Buffer.from(await f.arrayBuffer()) }, { keepLines: true })
  } catch {
    return { error: 'That file couldn’t be read. Try saving it again as .xlsx or .csv.' }
  }
  const p = await payload()
  const { loadTournament } = await import('./data')
  const data = await loadTournament(p, Number(fd.get('tournament')))
  if (!data) return { error: 'Tournament not found.' }
  const { localYmd } = await import('@/lib/time')
  const { matchSquads, parseFinalsSheet } = await import('@/fixtures/finals')
  const last = data.t.endDate ?? data.t.startDate
  // Finals are usually on the last day: rows without a date use it
  const sheet = parseFinalsSheet(rows, { now: new Date(data.t.startDate), date: last ? localYmd(new Date(last)) : null })
  if ('error' in sheet) return { error: sheet.error, fileName: f.name }
  if (!sheet.rows.length) return { error: `No games found under the headings${sheet.problems.length ? ` (${sheet.problems.length} row${sheet.problems.length === 1 ? '' : 's'} couldn’t be read)` : ''}.`, fileName: f.name }
  const year = Number(localYmd(new Date(data.t.startDate)).slice(0, 4))
  const teamIds = data.teams.map((s) => rel(s.team)).filter((x): x is number => Boolean(x))
  const { docs } = teamIds.length ? await p.find({ collection: 'teams', where: { id: { in: teamIds } }, depth: 0, limit: 200, overrideAccess: true, pagination: false, select: { fixtures: true } }) : { docs: [] }
  const possibleOf = (s: TournamentSquad) => ((docs as Team[]).find((x) => x.id === rel(s.team))?.fixtures ?? []).filter((x) => x.possible).length
  const squads = data.teams.map((s) => ({ id: s.id, name: s.name, birthYears: s.birthYears ?? [], possible: possibleOf(s) }))
  return {
    fileName: f.name,
    sheet,
    matches: sheet.labels.map((label) => ({ label, squads: matchSquads(label, squads, year) })),
    squads: squads.map(({ id, name, possible }) => ({ id, name, possible })),
  }
}

/** Step 2: save each team's possible finals (replacing the ones from an earlier upload; confirmed games stay). */
export async function saveFinals(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const { fixturesPath } = await import('./paths')
  const go = (kind: 'done' | 'error', msg: string): never => redirect(`${fixturesPath(tid)}?${kind}=${encodeURIComponent(msg)}`)
  if (!(await managementOrNull())) go('error', 'Management only.')
  let plan: unknown = []
  try { plan = JSON.parse(String(fd.get('plan') ?? '[]')) } catch { go('error', 'Something went wrong reading the finals. Upload the file again.') }
  const p = await payload()
  const { loadTournament } = await import('./data')
  const data = await loadTournament(p, tid)
  if (!data) go('error', 'Tournament not found.')
  const { withFinals } = await import('@/fixtures/finals')
  const { ensureTournamentTeam } = await import('@/tournaments/service')
  let teams = 0, games = 0
  for (const item of (Array.isArray(plan) ? plan : []).slice(0, 50) as { squad?: unknown; games?: unknown }[]) {
    const squad = data!.teams.find((s) => s.id === Number(item?.squad))
    if (!squad) continue
    const finals = (Array.isArray(item.games) ? item.games.slice(0, 40) : []).map(cleanFixture).filter((x) => x !== null).map((x) => ({ ...x, possible: true }))
    if (!finals.length) continue
    const teamId = rel(squad.team) ?? (await ensureTournamentTeam(p, squad.id))
    const team = (await p.findByID({ collection: 'teams', id: teamId, depth: 0, overrideAccess: true })) as Team
    const r = withFinals((team.fixtures ?? []) as never, finals)
    await p.update({ collection: 'teams', id: teamId, overrideAccess: true, data: { fixtures: r.fixtures as Team['fixtures'], sections: { ...(team.sections ?? {}), fixtures: true } } })
    revalidatePath(`/teams/${team.slug}`)
    teams++
    games += r.added
  }
  if (!teams) go('error', 'No finals to save. Tick at least one team for each age group.')
  revalidatePath(tournamentPath(tid), 'layout')
  go('done', `${games} possible final${games === 1 ? '' : 's'} saved to ${teams} team${teams === 1 ? '' : 's'}. Families see them marked “Possible final” until you confirm them.`)
}
