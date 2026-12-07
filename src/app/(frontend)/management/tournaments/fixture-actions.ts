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
