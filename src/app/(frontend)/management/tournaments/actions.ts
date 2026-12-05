'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { localToUtc } from '@/lib/time'
import { invitePlayers, TournamentError } from '@/tournaments/service'

const go = (path: string, kind: 'done' | 'error', msg: string): never => redirect(`${path}${path.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`)
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const num = (fd: FormData, k: string) => (s(fd, k) === '' ? null : Number(s(fd, k)))

function tournamentData(fd: FormData, back: string) {
  const name = s(fd, 'name')
  if (!name) go(back, 'error', 'Give the tournament a name.')
  const start = s(fd, 'startDate')
  const rsvpDate = s(fd, 'rsvpDate')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) go(back, 'error', 'Choose the start date.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rsvpDate)) go(back, 'error', 'Choose the RSVP deadline.')
  const end = s(fd, 'endDate')
  if (end && end < start) go(back, 'error', 'The end date is before the start date.')
  const rsvp = localToUtc(rsvpDate, s(fd, 'rsvpTime') || '20:00')
  if (rsvp.toISOString().slice(0, 10) > start) go(back, 'error', 'The RSVP deadline must be before the tournament.')
  const size = num(fd, 'squadSize') ?? 10
  if (!(size >= 1 && size <= 40)) go(back, 'error', 'Squad size must be 1–40.')
  const fee = num(fd, 'fee')
  if (fee !== null && !(fee >= 0)) go(back, 'error', 'The fee must be a number.')
  return {
    name, startDate: localToUtc(start, '09:00').toISOString(), endDate: end ? localToUtc(end, '17:00').toISOString() : null,
    venue: s(fd, 'venue') || null, ageGroups: s(fd, 'ageGroups') || null, squadSize: size, fee: fee || null,
    rsvpDeadline: rsvp.toISOString(), arrivalTime: s(fd, 'arrivalTime') || null, whatToBring: s(fd, 'whatToBring') || null, details: s(fd, 'details') || null,
  }
}

export async function createTournament(fd: FormData) {
  if (!(await managementOrNull())) go('/management/tournaments', 'error', 'Management only.')
  const t = await (await payload()).create({ collection: 'rfa-tournaments', overrideAccess: true, data: tournamentData(fd, '/management/tournaments') })
  redirect(`/management/tournaments/${t.id}?done=${encodeURIComponent('Tournament created — now add a squad.')}`)
}

export async function updateTournament(fd: FormData) {
  const id = Number(fd.get('id'))
  const back = `/management/tournaments/${id}`
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  await (await payload()).update({ collection: 'rfa-tournaments', id, overrideAccess: true, data: tournamentData(fd, back) })
  revalidatePath(back)
  go(back, 'done', 'Saved.')
}

export async function addSquad(fd: FormData) {
  const id = Number(fd.get('tournament'))
  const back = `/management/tournaments/${id}`
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const name = s(fd, 'name')
  if (!name) go(back, 'error', 'Name the squad, e.g. U11 Squad A.')
  const years = s(fd, 'birthYears').split(/[\s,]+/).map(Number).filter((y) => y > 1990 && y < 2100)
  const limit = num(fd, 'limit')
  const sq = await (await payload()).create({ collection: 'tournament-squads', overrideAccess: true, data: { tournament: id, name, birthYears: years, limit: limit || null } })
  redirect(`${back}?squad=${sq.id}&done=${encodeURIComponent(`${name} added — choose players to invite.`)}#squad-${sq.id}`)
}

export async function invite(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = `/management/tournaments/${tid}?squad=${squad}`
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const keys = fd.getAll('player').map(String).filter(Boolean)
  if (!keys.length) go(back, 'error', 'Tick the players to invite.')
  let msg = ''
  try {
    const p = await payload()
    const { resolveInvitees } = await import('@/tournaments/service')
    const r = await invitePlayers(p, squad, await resolveInvitees(p, keys), me!)
    msg = `Invite sent to ${r.invited} famil${r.invited === 1 ? 'y' : 'ies'} (email + phone notification)${r.skipped ? ` · ${r.skipped} already invited` : ''}.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(`/management/tournaments/${tid}`)
  go(back, 'done', msg)
}

/** Send expired invites again (one row, or every expired invite in the squad). */
export async function reinvite(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = `/management/tournaments/${tid}?squad=${squad}`
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const ids = fd.getAll('invite').map(Number).filter(Boolean)
  let msg = ''
  try {
    const { reinvitePlayers } = await import('@/tournaments/service')
    const r = await reinvitePlayers(await payload(), squad, ids, me!)
    msg = `Invite sent again to ${r.reinvited} famil${r.reinvited === 1 ? 'y' : 'ies'} (email, text + phone notification) with a new link.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(`/management/tournaments/${tid}`)
  go(back, 'done', msg)
}

export async function withdrawInvite(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const back = `/management/tournaments/${tid}?squad=${Number(fd.get('squad'))}`
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  await (await payload()).update({ collection: 'tournament-invites', id: Number(fd.get('invite')), overrideAccess: true, data: { status: 'withdrawn' } })
  go(back, 'done', 'Invite withdrawn — that place is free to invite someone else.')
}

/** Edit a squad: name, years of birth and squad size (never below the players who've already accepted). */
export async function updateSquad(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = `/management/tournaments/${tid}?squad=${id}`
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const name = s(fd, 'name')
  if (!name) go(back, 'error', 'The squad needs a name.')
  const years = s(fd, 'birthYears').split(/[\s,]+/).map(Number).filter((y) => y > 1990 && y < 2100)
  const limit = num(fd, 'limit')
  if (limit !== null && !(limit >= 1 && limit <= 40)) go(back, 'error', 'Squad size must be 1–40 (or blank for the tournament’s).')
  const p = await payload()
  const t = await p.findByID({ collection: 'rfa-tournaments', id: tid, depth: 0, overrideAccess: true })
  const { totalDocs: taken } = await p.count({ collection: 'tournament-invites', where: { squad: { equals: id }, status: { in: ['accepted', 'paid'] } }, overrideAccess: true })
  const size = limit ?? t.squadSize ?? 10
  if (size < taken) go(back, 'error', `${taken} players have already accepted — the squad size can’t be less than ${taken}. Withdraw a player first.`)
  const coaches = fd.getAll('coaches').map(Number).filter(Boolean)
  await p.update({ collection: 'tournament-squads', id, overrideAccess: true, data: { name, birthYears: years, limit: limit || null, coaches } })
  // Keep the squad's team page in step (name, coaches, tournament info) — created the first time
  const { ensureTournamentTeam } = await import('@/tournaments/service')
  await ensureTournamentTeam(p, id)
  revalidatePath(`/management/tournaments/${tid}`)
  go(back, 'done', `${name} saved.`)
}

/** Remove a squad nobody has been invited to. */
export async function deleteSquad(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = `/management/tournaments/${tid}`
  if (!(await managementOrNull())) go(`${back}?squad=${id}`, 'error', 'Management only.')
  const p = await payload()
  const { totalDocs } = await p.count({ collection: 'tournament-invites', where: { squad: { equals: id } }, overrideAccess: true })
  if (totalDocs) go(`${back}?squad=${id}`, 'error', 'Players have been invited to this squad — withdraw them instead of removing the squad.')
  await p.delete({ collection: 'tournament-squads', id, overrideAccess: true })
  revalidatePath(back)
  go(back, 'done', 'Squad removed.')
}

/** Turn a squad's join link on or off. */
export async function joinLinkAction(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = `/management/tournaments/${tid}?squad=${id}`
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const open = fd.get('open') === 'on'
  const { setJoinLink } = await import('@/tournaments/service')
  await setJoinLink(await payload(), id, open)
  revalidatePath(`/management/tournaments/${tid}`)
  go(back, 'done', open ? 'Join link is on — copy it and share it with the group.' : 'Join link turned off — the link no longer works.')
}
