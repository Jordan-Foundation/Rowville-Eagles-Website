'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import type { Payload } from 'payload'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { toE164 } from '@/lib/sms'
import type { RfaTournament, TournamentInvite, TournamentSquad, User } from '@/payload-types'
import { contactPath, tournamentPath } from './paths'

const go = (path: string, kind: 'done' | 'error', msg: string): never => redirect(`${path}?${kind}=${encodeURIComponent(msg)}`)
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const q = { depth: 0, overrideAccess: true } as const

async function load(fd: FormData) {
  const tid = Number(fd.get('tournament')), sid = Number(fd.get('squad')), iid = Number(fd.get('invite'))
  const back = contactPath(tid, sid, iid)
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const p = await payload()
  const inv = (await p.findByID({ ...q, collection: 'tournament-invites', id: iid, disableErrors: true })) as TournamentInvite | null
  if (!inv || rel(inv.squad) !== sid || rel(inv.tournament) !== tid) go(back, 'error', 'Invite not found.')
  return { p, me: me!, inv: inv!, tid, sid, back }
}

/** Email + text the invite again (same link). An expired invite gets a new link, as with Re-invite. */
async function sendAgain(p: Payload, inv: TournamentInvite, me: User): Promise<string> {
  const { reinvitePlayers, sendInvite, TournamentError } = await import('@/tournaments/service')
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(inv.tournament)! })) as RfaTournament
  const sq = (await p.findByID({ ...q, collection: 'tournament-squads', id: rel(inv.squad)! })) as TournamentSquad
  if (inv.status === 'expired') {
    try {
      await reinvitePlayers(p, sq.id, [inv.id], me)
    } catch (e) {
      if (e instanceof TournamentError) return e.message
      throw e
    }
  } else if (inv.status === 'invited' || inv.status === 'accepted') {
    if (inv.status === 'invited' && new Date(t.rsvpDeadline) <= new Date()) return 'The RSVP deadline has passed. Move it later first, then send the invite again.'
    await sendInvite(p, inv, t, sq, 'invite')
  } else return `The invite can’t be sent again because ${inv.playerName ?? 'the player'} has ${inv.status === 'paid' ? 'already confirmed' : inv.status === 'declined' ? 'declined' : 'been withdrawn'}.`
  return ''
}

export async function resendInvite(fd: FormData) {
  const { p, me, inv, tid, back } = await load(fd)
  const problem = await sendAgain(p, inv, me)
  if (problem) go(back, 'error', problem)
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', 'Invite sent again (email, text and app notification). The messages below show whether it got through.')
}

/** Correct a family member's email or mobile (and usually send the invite again to the new details). */
export async function updateContact(fd: FormData) {
  const { p, me, inv, tid, back } = await load(fd)
  const uid = Number(fd.get('user'))
  const u = (await p.findByID({ ...q, collection: 'users', id: uid, disableErrors: true })) as User | null
  if (!u || (u.id !== rel(inv.account) && rel(u.familyAccount) !== rel(inv.account))) go(back, 'error', 'That person isn’t part of this family.')
  const email = s(fd, 'email').toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) go(back, 'error', 'That email address doesn’t look right.')
  const phoneIn = s(fd, 'phone')
  const e164 = phoneIn ? toE164(phoneIn) : null
  if (phoneIn && !e164) go(back, 'error', 'Enter an Australian mobile number, e.g. 0412 345 678.')
  const phone = e164 ? `0${e164.slice(3)}` : null
  const data: Partial<User> = {}
  if (email !== (u!.email ?? '').toLowerCase()) {
    const { docs } = await p.find({ ...q, collection: 'users', where: { email: { equals: email } }, limit: 1 })
    if (docs[0] && docs[0].id !== u!.id) go(back, 'error', `${email} already belongs to another account (${[docs[0].firstName, docs[0].lastName].filter(Boolean).join(' ') || 'another family'}). Check with the family which address is right.`)
    data.email = email
  }
  if ((toE164(u!.phone) ?? null) !== e164) data.phone = phone
  const changed = Object.keys(data).length > 0
  if (changed) await p.update({ ...q, collection: 'users', id: u!.id, data, context: { skipWelcome: true } })
  let msg = changed ? `Saved: ${[data.email && `email ${data.email}`, 'phone' in data && (data.phone ? `mobile ${data.phone}` : 'mobile removed')].filter(Boolean).join(', ')}.` : 'No changes to save.'
  if (fd.get('resend') === 'on') {
    const problem = await sendAgain(p, inv, me)
    msg += problem ? ` Not sent again: ${problem}` : ' Invite sent again to the new details.'
  }
  revalidatePath(tournamentPath(tid), 'layout')
  go(back, 'done', msg)
}
