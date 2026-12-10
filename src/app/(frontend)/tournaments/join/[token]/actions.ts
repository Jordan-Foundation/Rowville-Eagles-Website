'use server'

import { redirect } from 'next/navigation'
import { payload } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { rateLimit } from '@/lib/form-guard'
import { ensureAccount, findOrCreateParticipant } from '@/lib/accounts'
import { joinSquad, squadByJoinToken, TournamentError, USED_LINK, yearAllowed } from '@/tournaments/service'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MOBILE = /^(\+?61|0)4\d{8}$/

/** From a squad's join link: choose (or add) a player and take a place. */
export async function joinAction(fd: FormData) {
  const token = String(fd.get('token') ?? '')
  const back = `/tournaments/join/${encodeURIComponent(token)}`
  const fail = (msg: string): never => redirect(`${back}?error=${encodeURIComponent(msg)}`)
  const s = (k: string) => String(fd.get(k) ?? '').trim()
  const p = await payload()
  const limited = await rateLimit(p, 'tournament-join', { perIp: 20 })
  if (limited) fail(limited)
  const user = await currentUser()
  let accountId: number
  let participantId: number
  const today = new Date().toISOString().slice(0, 10)
  const player = () => {
    const dob = s('dob')
    if (!s('playerFirst') || !s('playerLast')) fail('Enter the player’s first and last name.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob > today) fail('Enter the player’s date of birth.')
    return { firstName: s('playerFirst').slice(0, 60), lastName: s('playerLast').slice(0, 60), dateOfBirth: dob }
  }
  if (user) {
    accountId = user.id
    if (s('player') && s('player') !== 'new') participantId = Number(s('player'))
    else participantId = (await findOrCreateParticipant(p, user.id, player())).id
  } else {
    const email = s('email').toLowerCase()
    const mobile = s('mobile').replace(/\s+/g, '')
    if (!s('parentFirst') || !s('parentLast')) fail('Enter your first and last name.')
    if (!EMAIL.test(email)) fail('Enter a valid email.')
    if (!MOBILE.test(mobile)) fail('Enter an Australian mobile number, e.g. 0412 345 678.')
    const kid = player()
    // Check the squad first, so nothing is created for a player who can't join
    const found = await squadByJoinToken(p, token)
    if (!found) fail('This join link has been turned off.')
    if (found!.closed) fail('The RSVP deadline for this tournament has passed.')
    if (found!.room <= 0) fail(found!.usedUp ? USED_LINK : `Sorry — ${found!.s.name} is full.`)
    if (!found!.link && !yearAllowed(found!.s.birthYears, kid.dateOfBirth)) fail(`${found!.s.name} is for players born in ${(found!.s.birthYears ?? []).join(' or ')}.`)
    // An existing account must log in first, so nobody can add a player to someone else's family
    const { totalDocs } = await p.count({ collection: 'users', where: { email: { equals: email } }, overrideAccess: true })
    if (totalDocs) fail('That email already has an account — log in (or use “Email me a login link”) to choose your player.')
    const { user: fresh } = await ensureAccount(p, { email, firstName: s('parentFirst'), lastName: s('parentLast'), phone: mobile })
    accountId = fresh.id
    participantId = (await findOrCreateParticipant(p, fresh.id, kid)).id
  }
  let to = back
  try {
    to = (await joinSquad(p, token, participantId!, accountId!)).to
  } catch (e) {
    if (!(e instanceof TournamentError)) throw e
    fail(e.message)
  }
  redirect(to)
}
