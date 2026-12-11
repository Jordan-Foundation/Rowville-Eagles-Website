'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { localToUtc } from '@/lib/time'
import { invitePlayers, TournamentError } from '@/tournaments/service'
import { teamPath, tournamentPath, tournamentsPath } from './paths'

const go = (path: string, kind: 'done' | 'error', msg: string): never => redirect(`${path}${path.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`)
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const num = (fd: FormData, k: string) => (s(fd, k) === '' ? null : Number(s(fd, k)))
/** A price typed as "60", "$60" or "60.50": null when blank, NaN when it isn't a price. */
const priceOf = (fd: FormData, k: string) => { const v = s(fd, k).replace(/[$,\s]/g, ''); return v === '' ? null : /^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 10000 ? Number(v) : NaN }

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
  if (!(size >= 1 && size <= 40)) go(back, 'error', 'Team size must be 1–40.')
  const fee = num(fd, 'fee')
  if (fee !== null && !(fee >= 0)) go(back, 'error', 'The fee must be a number.')
  return {
    name, startDate: localToUtc(start, '09:00').toISOString(), endDate: end ? localToUtc(end, '17:00').toISOString() : null,
    venue: s(fd, 'venue') || null, ageGroups: s(fd, 'ageGroups') || null, squadSize: size, fee: fee || null,
    rsvpDeadline: rsvp.toISOString(), arrivalTime: s(fd, 'arrivalTime') || null, whatToBring: s(fd, 'whatToBring') || null, details: s(fd, 'details') || null,
  }
}

export async function createTournament(fd: FormData) {
  const back = `${tournamentsPath}/new`
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const t = await (await payload()).create({ collection: 'rfa-tournaments', overrideAccess: true, data: tournamentData(fd, back) })
  revalidatePath(tournamentsPath)
  redirect(`${tournamentPath(t.id)}?done=${encodeURIComponent('Tournament created. Now create its first team.')}`)
}

export async function updateTournament(fd: FormData) {
  const id = Number(fd.get('id'))
  const back = tournamentPath(id)
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  await (await payload()).update({ collection: 'rfa-tournaments', id, overrideAccess: true, data: tournamentData(fd, back) })
  revalidatePath(back)
  go(back, 'done', 'Tournament details saved.')
}

/** Create a team in a tournament (its team page is made straight away). */
export async function addSquad(fd: FormData) {
  const id = Number(fd.get('tournament'))
  const back = tournamentPath(id)
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const name = s(fd, 'name')
  if (!name) go(back, 'error', 'Name the team, e.g. U11 Team A.')
  const years = s(fd, 'birthYears').split(/[\s,]+/).map(Number).filter((y) => y > 1990 && y < 2100)
  const limit = num(fd, 'limit')
  if (limit !== null && !(limit >= 1 && limit <= 40)) go(back, 'error', 'Team size must be 1–40 (or blank for the tournament’s).')
  const p = await payload()
  const sq = await p.create({ collection: 'tournament-squads', overrideAccess: true, data: { tournament: id, name, birthYears: years, limit: limit || null } })
  const { ensureTournamentTeam } = await import('@/tournaments/service')
  await ensureTournamentTeam(p, sq.id)
  revalidatePath(back)
  redirect(`${teamPath(id, sq.id, 'invite')}&done=${encodeURIComponent(`${name} created. Choose players to invite.`)}`)
}

/** Make the team page for an older team that doesn't have one yet. */
export async function createTeamPage(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = teamPath(tid, id, 'page')
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const { ensureTournamentTeam } = await import('@/tournaments/service')
  await ensureTournamentTeam(await payload(), id)
  revalidatePath(back)
  go(back, 'done', 'Team page created.')
}

export async function invite(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad, 'invite')
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const keys = fd.getAll('player').map(String).filter(Boolean)
  if (!keys.length) go(back, 'error', 'Tick the players to invite.')
  // Optional special price for the ticked players (e.g. they can only come some days)
  const price = priceOf(fd, 'price')
  const priceNote = s(fd, 'priceNote').slice(0, 120)
  if (Number.isNaN(price)) go(back, 'error', 'Enter the special price in dollars, e.g. 60 (or leave it blank for the usual fee).')
  if (price === null && priceNote) go(back, 'error', 'Enter the special price, or clear “What it covers”.')
  let msg = ''
  try {
    const p = await payload()
    const { resolveInvitees } = await import('@/tournaments/service')
    // One invite per child, even when a child has more than one player record
    const { oneInvitePerChild } = await import('@/players/duplicate-service')
    const g = await oneInvitePerChild(p, squad, await resolveInvitees(p, keys))
    if (!g.keep.length) go(back, 'error', g.already.length ? `${g.already.join(', ')} ${g.already.length === 1 ? 'is' : 'are'} already in this team (under another player record for the same child).` : 'Tick the players to invite.')
    const r = await invitePlayers(p, squad, g.keep, me!, price === null ? undefined : { price, priceNote })
    const extra = [price !== null && `special price $${price.toFixed(2)}${priceNote ? ` (${priceNote})` : ''}`, r.skipped && `${r.skipped} already invited`, g.already.length && `${g.already.join(', ')} already in this team under another player record`, g.doubled && `${g.doubled} ticked twice (same child)`].filter(Boolean)
    msg = `Invite sent to ${r.invited} famil${r.invited === 1 ? 'y' : 'ies'} (email + phone notification)${extra.length ? ` · ${extra.join(' · ')}` : ''}.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** Send expired invites again (one row, or every expired invite in the squad). */
export async function reinvite(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad)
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
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** A personal special price link for one player (e.g. no account yet, coming only some days); sent if an email / mobile is given. */
export async function priceLinkAction(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad, 'invite')
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const price = priceOf(fd, 'price')
  if (price === null || Number.isNaN(price)) go(back, 'error', 'Enter the price in dollars, e.g. 60.')
  let msg = ''
  try {
    const { addPriceLink } = await import('@/tournaments/service')
    const r = await addPriceLink(await payload(), squad, { firstName: s(fd, 'firstName'), lastName: s(fd, 'lastName'), price: price!, priceNote: s(fd, 'priceNote'), email: s(fd, 'email'), mobile: s(fd, 'mobile') })
    msg = `Link made for ${s(fd, 'firstName')} ${s(fd, 'lastName')} ($${price!.toFixed(2)}).${r.sent.length ? ` Sent by ${r.sent.join(' and ')}.` : ' Copy it below and send it to the family.'}`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** Turn a player's special price link off (or back on). */
export async function priceLinkOpenAction(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad, 'invite')
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const open = s(fd, 'open') === 'on'
  try {
    const { setPriceLinkOpen } = await import('@/tournaments/service')
    await setPriceLinkOpen(await payload(), squad, s(fd, 'token'), open)
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', open ? `${s(fd, 'name')}’s link is back on.` : `${s(fd, 'name')}’s link is off. It no longer works.`)
}

/** Email / text / app-notify every confirmed family the team's first games (held until 9am overnight). */
export async function sendFirstGamesAction(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad, 'fixtures')
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  if (s(fd, 'sent') && s(fd, 'again') !== 'on') go(back, 'error', 'These have already been sent. Tick “Send again” to send them again.')
  let msg = ''
  try {
    const { sendFirstGames } = await import('@/tournaments/first-games')
    const r = await sendFirstGames(await payload(), squad, { email: s(fd, 'email') === 'on', sms: s(fd, 'sms') === 'on', push: s(fd, 'push') === 'on', note: s(fd, 'note') })
    msg = r.held ? `It’s between 9pm and 9am, so the first games will go to ${r.summary.replace(' (held until 9am)', '')} at 9am.` : `First games sent to ${r.summary}.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** Give one player a special price (or put them back on the usual fee). */
export async function setPrice(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad)
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const usual = s(fd, 'usual') === 'on'
  const price = usual ? null : priceOf(fd, 'price')
  if (Number.isNaN(price) || (!usual && price === null)) go(back, 'error', 'Enter the special price in dollars, e.g. 60 (or tick “Usual fee”).')
  let msg = ''
  try {
    const { setInvitePrice } = await import('@/tournaments/service')
    const tell = s(fd, 'tell') === 'on'
    const r = await setInvitePrice(await payload(), { invite: Number(fd.get('invite')), squad, price, priceNote: s(fd, 'priceNote'), tell })
    const name = s(fd, 'name')
    msg = r.status === 'paid'
      ? `${name}: no fee now, so the place is confirmed${tell ? ' and the family has been emailed' : ''}.`
      : `${name}: ${price === null ? 'back on the usual fee' : 'special price saved'} ($${r.fee.toFixed(2)})${tell ? (r.status === 'invited' ? '. The invite has been sent again with the new price' : r.status === 'accepted' ? '. The family has been emailed the new amount' : '') : ''}${r.status === 'expired' ? '. It applies when you re-invite them' : ''}.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** Withdraw a place that isn't paid yet (an unpaid invoice for it is cancelled). */
export async function withdrawInvite(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const back = teamPath(tid, Number(fd.get('squad')))
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  let msg = ''
  try {
    const { withdrawPlace } = await import('@/tournaments/moves')
    const r = await withdrawPlace(await payload(), Number(fd.get('invite')))
    msg = `${r.name} withdrawn${r.cancelled ? ' and their unpaid invoice cancelled' : ''}. That place is free to invite someone else.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** Move ticked players (with their place, invoice and payment) to another team in the same tournament. */
export async function movePlayers(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const from = Number(fd.get('squad'))
  const back = teamPath(tid, from)
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const to = Number(fd.get('to'))
  if (!to) go(back, 'error', 'Choose the team to move them to.')
  const ids = fd.getAll('invite').map(Number).filter(Boolean)
  if (!ids.length) go(back, 'error', 'Tick the players to move.')
  let msg = ''
  try {
    const { movePlaces } = await import('@/tournaments/moves')
    const r = await movePlaces(await payload(), { from, to, invites: ids, tell: fd.get('tell') === 'on', by: me! })
    msg = `${r.moved} player${r.moved === 1 ? '' : 's'} moved to ${r.team}${fd.get('tell') === 'on' ? ' and their families told' : ''}.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}

/** Add players already confirmed in another team at this tournament, with no extra charge. */
export async function addNoCharge(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const squad = Number(fd.get('squad'))
  const back = teamPath(tid, squad, 'invite')
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const keys = fd.getAll('player').map(String).filter(Boolean)
  if (!keys.length) go(back, 'error', 'Tick the players to add.')
  const ids = keys.filter((k) => k.startsWith('p:')).map((k) => Number(k.slice(2))).filter(Boolean)
  if (ids.length < keys.length) go(back, 'error', 'Only players who are already confirmed in another team can be added with no extra charge. Untick the others, or use “Invite ticked players”.')
  let msg = ''
  try {
    const { addWithoutCharge } = await import('@/tournaments/moves')
    const r = await addWithoutCharge(await payload(), { squad, participants: ids, tell: true, by: me! })
    msg = `${r.added} player${r.added === 1 ? '' : 's'} added to ${r.team} with no extra charge. They’re confirmed and on the team page.`
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(back, 'error', e.message)
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(teamPath(tid, squad), 'done', msg)
}

/** Edit a team: name, years of birth, team size (never below the players who've already accepted) and coaches. */
export async function updateSquad(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = teamPath(tid, id, 'settings')
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const name = s(fd, 'name')
  if (!name) go(back, 'error', 'The team needs a name.')
  const years = s(fd, 'birthYears').split(/[\s,]+/).map(Number).filter((y) => y > 1990 && y < 2100)
  const limit = num(fd, 'limit')
  if (limit !== null && !(limit >= 1 && limit <= 40)) go(back, 'error', 'Team size must be 1–40 (or blank for the tournament’s).')
  const p = await payload()
  const t = await p.findByID({ collection: 'rfa-tournaments', id: tid, depth: 0, overrideAccess: true })
  const { totalDocs: taken } = await p.count({ collection: 'tournament-invites', where: { squad: { equals: id }, status: { in: ['accepted', 'paid'] } }, overrideAccess: true })
  const size = limit ?? t.squadSize ?? 10
  if (size < taken) go(back, 'error', `${taken} players have already accepted so the team size can’t be less than ${taken}. Withdraw a player first.`)
  const coaches = fd.getAll('coaches').map(Number).filter(Boolean)
  await p.update({ collection: 'tournament-squads', id, overrideAccess: true, data: { name, birthYears: years, limit: limit || null, coaches } })
  // Keep the squad's team page in step (name, coaches, tournament info) — created the first time
  const { ensureTournamentTeam } = await import('@/tournaments/service')
  await ensureTournamentTeam(p, id)
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', `${name} saved.`)
}

/** Delete a team once nobody is in it (move or withdraw them first). Its team page is archived. */
export async function deleteSquad(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = tournamentPath(tid)
  if (!(await managementOrNull())) go(teamPath(tid, id, 'settings'), 'error', 'Management only.')
  let name = ''
  try {
    const { removeTeam } = await import('@/tournaments/moves')
    name = (await removeTeam(await payload(), id)).name
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    go(teamPath(tid, id, 'settings'), 'error', e.message)
  }
  revalidatePath(back, 'layout')
  go(back, 'done', `${name} deleted.`)
}

/** Turn a squad's join link on or off. */
export async function joinLinkAction(fd: FormData) {
  const tid = Number(fd.get('tournament'))
  const id = Number(fd.get('squad'))
  const back = teamPath(tid, id, 'invite')
  if (!(await managementOrNull())) go(back, 'error', 'Management only.')
  const open = fd.get('open') === 'on'
  const { setJoinLink } = await import('@/tournaments/service')
  await setJoinLink(await payload(), id, open)
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', open ? 'Join link is on. Copy it and share it with the group.' : 'Join link turned off. The link no longer works.')
}
