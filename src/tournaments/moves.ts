import { randomBytes } from 'crypto'
import type { Payload } from 'payload'
import type { Participant, RfaTournament, TournamentInvite, TournamentSquad, User } from '@/payload-types'
import { openPlaces, squadLimit, TournamentError, ensureTournamentTeam, inviteUrl } from './service'
import { birthYearOf } from '../lib/age-groups'
import { formatDate } from '../lib/format'

/**
 * Management moves on tournament teams: move players between teams (their place, fee and invoice go with them),
 * add a player who is already confirmed in another team without charging again, withdraw a place, delete a team.
 * Nothing here charges a family or takes money; withdrawing an unpaid place cancels its unpaid invoice.
 */

const q = { overrideAccess: true, depth: 0 } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const ACTIVE = ['invited', 'accepted', 'paid'] as const
export const isActive = (i: Pick<TournamentInvite, 'status'>) => (ACTIVE as readonly string[]).includes(i.status)

async function teamOf(p: Payload, id: number) {
  const s = (await p.findByID({ ...q, collection: 'tournament-squads', id, disableErrors: true })) as TournamentSquad | null
  if (!s || s.removedAt) throw new TournamentError('That team no longer exists.')
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(s.tournament)! })) as RfaTournament
  const { docs: invites } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: s.id } }, limit: 1000, pagination: false })
  return { s, t, invites: invites as TournamentInvite[] }
}

/** Pure: which of these players can move into a team (room, and not already in it). */
export function planMove(moving: Pick<TournamentInvite, 'id' | 'participant' | 'playerName'>[], target: { limit: number; invites: Pick<TournamentInvite, 'id' | 'status' | 'participant' | 'invoice'>[] }) {
  const room = openPlaces(target.limit, target.invites as TournamentInvite[])
  if (moving.length > room) return { error: `Only ${room} place${room === 1 ? '' : 's'} left in that team. Make it bigger in its Settings, or move fewer players.` }
  const clear: number[] = []
  for (const m of moving) {
    const there = target.invites.find((i) => rel(i.participant) === rel(m.participant))
    if (!there) continue
    if (isActive(there)) return { error: `${m.playerName} is already in that team.` }
    if (there.invoice) return { error: `${m.playerName} has an old invoice in that team, so they can’t be moved there. Ask for help.` }
    clear.push(there.id) // an old declined / expired / withdrawn invite with no invoice: replaced by the moved place
  }
  return { clear }
}

async function familyEmails(p: Payload, accountId: number | null) {
  if (!accountId) return []
  const parent = (await p.findByID({ ...q, collection: 'users', id: accountId, disableErrors: true })) as User | null
  if (!parent) return []
  const { docs: others } = await p.find({ ...q, collection: 'users', where: { familyAccount: { equals: accountId } }, limit: 5, pagination: false })
  return [parent, ...(others as User[])]
}

async function tell(p: Payload, inv: TournamentInvite, t: RfaTournament, heading: string, intro: string, extra?: { label: string; href: string }) {
  const { sendEmail } = await import('../lib/email')
  const { emailLayout } = await import('../lib/email-templates')
  for (const u of await familyEmails(p, rel(inv.account))) {
    await sendEmail(p, { to: u.email, subject: `${heading} — ${t.name}`, html: emailLayout('academy', [{ heading, intro, ...(extra ? { cta: extra } : {}) }]), sender: 'academy', userId: u.id }).catch((e) => p.logger.error({ err: e, msg: `Tournament team email ${inv.id} failed` }))
  }
}

/** Move players' places to another team in the same tournament. Status, invoice and payment stay with the place. */
export async function movePlaces(p: Payload, o: { from: number; to: number; invites: number[]; tell: boolean; by: User }) {
  if (o.from === o.to) throw new TournamentError('Choose a different team.')
  const from = await teamOf(p, o.from)
  const to = await teamOf(p, o.to)
  if (rel(from.s.tournament) !== rel(to.s.tournament)) throw new TournamentError('Players can only move between teams in the same tournament.')
  const moving = from.invites.filter((i) => o.invites.includes(i.id) && isActive(i))
  if (!moving.length) throw new TournamentError('Tick the players to move.')
  const plan = planMove(moving, { limit: squadLimit(to.t, to.s), invites: to.invites })
  if ('error' in plan) throw new TournamentError(plan.error)
  for (const id of plan.clear ?? []) await p.delete({ ...q, collection: 'tournament-invites', id })
  const oldTeam = rel(from.s.team)
  const newTeam = moving.some((i) => i.status === 'paid') ? await ensureTournamentTeam(p, to.s.id) : null
  const { addMember } = await import('../teams/service')
  for (const inv of moving) {
    await p.update({ ...q, collection: 'tournament-invites', id: inv.id, data: { squad: to.s.id } })
    if (inv.status === 'paid') {
      if (oldTeam) {
        const { docs } = await p.find({ ...q, collection: 'team-members', where: { team: { equals: oldTeam }, participant: { equals: rel(inv.participant) } }, limit: 1, pagination: false })
        if (docs[0]?.active) await p.update({ ...q, collection: 'team-members', id: docs[0].id, data: { active: false } })
      }
      if (newTeam && rel(inv.account)) await addMember(p, { team: newTeam, participant: rel(inv.participant)!, account: rel(inv.account)!, source: 'registration' })
    }
    if (o.tell) {
      const first = (inv.playerName ?? '').split(' ')[0] || 'Your player'
      const answer = inv.status === 'invited' || inv.status === 'accepted'
      await tell(p, inv, from.t, `${first} has moved to ${to.s.name}`, `${esc(first)} will now play in <strong>${esc(to.s.name)}</strong> at ${esc(from.t.name)} (previously ${esc(from.s.name)}). ${inv.status === 'paid' ? 'Their place and payment carry across, so there’s nothing to pay.' : inv.status === 'accepted' ? 'Your place carries across. The fee is the same, and the payment link you already have still works.' : 'The invite you received still works.'}`, answer ? { label: inv.status === 'accepted' ? 'Pay to confirm' : 'Reply to the invite', href: inviteUrl(inv) } : undefined)
    }
  }
  return { moved: moving.length, team: to.s.name }
}

/** Pure: the note kept on a place added with no extra charge. */
export const noChargeNote = (otherTeams: string[], by: Pick<User, 'firstName' | 'lastName' | 'email'>, at: Date) =>
  `No extra charge: already confirmed in ${otherTeams.join(' and ')}. Decided by ${[by.firstName, by.lastName].filter(Boolean).join(' ') || by.email}, ${formatDate(at.toISOString(), { day: 'numeric', month: 'short', year: 'numeric' })}.`

/**
 * Put players who are already confirmed (paid) in another team at this tournament into this team as well, with no
 * extra charge. They're confirmed straight away and added to the team page; the decision is noted on the place.
 */
export async function addWithoutCharge(p: Payload, o: { squad: number; participants: number[]; tell: boolean; by: User; now?: Date }) {
  const now = o.now ?? new Date()
  const here = await teamOf(p, o.squad)
  const { docs: all } = await p.find({ ...q, collection: 'tournament-invites', where: { tournament: { equals: here.t.id }, status: { equals: 'paid' } }, limit: 5000, pagination: false })
  const { docs: squads } = await p.find({ ...q, collection: 'tournament-squads', where: { tournament: { equals: here.t.id } }, limit: 200, pagination: false })
  const name = (id: number | null) => squads.find((s) => s.id === id)?.name ?? 'another team'
  const ids = [...new Set(o.participants)]
  const notPaid: string[] = []
  const plan: { kid: number; other: string[]; reuse?: TournamentInvite }[] = []
  for (const kid of ids) {
    const elsewhere = (all as TournamentInvite[]).filter((i) => rel(i.participant) === kid && rel(i.squad) !== here.s.id && !squads.find((s) => s.id === rel(i.squad))?.removedAt)
    const mine = here.invites.find((i) => rel(i.participant) === kid)
    if (mine && isActive(mine)) continue // already in this team
    if (!elsewhere.length) {
      const k = (await p.findByID({ ...q, collection: 'participants', id: kid, disableErrors: true })) as Participant | null
      notPaid.push(k ? k.firstName : `#${kid}`)
      continue
    }
    if (mine?.invoice) throw new TournamentError(`${mine.playerName} has an old invoice in this team. Ask for help.`)
    plan.push({ kid, other: elsewhere.map((i) => name(rel(i.squad))), reuse: mine })
  }
  if (notPaid.length) throw new TournamentError(`${notPaid.join(', ')} ${notPaid.length === 1 ? 'isn’t' : 'aren’t'} confirmed (paid) in another team at this tournament, so they can’t be added with no extra charge. Use “Invite ticked players” instead.`)
  if (!plan.length) throw new TournamentError('Tick players who are confirmed in another team.')
  const room = openPlaces(squadLimit(here.t, here.s), here.invites)
  if (plan.length > room) throw new TournamentError(`Only ${room} place${room === 1 ? '' : 's'} left in ${here.s.name}. Make it bigger in Settings, or add fewer players.`)
  await ensureTournamentTeam(p, here.s.id)
  const iso = now.toISOString()
  for (const x of plan) {
    const kid = (await p.findByID({ ...q, collection: 'participants', id: x.kid })) as Participant
    const data = { status: 'paid' as const, invitedAt: iso, respondedAt: iso, paidAt: iso, invitedBy: o.by.id, feeNote: noChargeNote(x.other, o.by, now) }
    // Creating it as paid adds the player to the team page (the collection's hook)
    const inv = (x.reuse
      ? await p.update({ ...q, collection: 'tournament-invites', id: x.reuse.id, data })
      : await p.create({ ...q, collection: 'tournament-invites', data: { ...data, tournament: here.t.id, squad: here.s.id, participant: kid.id, account: rel(kid.account), playerName: `${kid.firstName} ${kid.lastName}`, birthYear: birthYearOf(kid.dateOfBirth), token: randomBytes(18).toString('base64url') } })) as TournamentInvite
    if (o.tell) await tell(p, inv, here.t, `${kid.firstName} is also in ${here.s.name}`, `${esc(kid.firstName)} will also play in <strong>${esc(here.s.name)}</strong> at ${esc(here.t.name)}, as well as ${esc(x.other.join(' and '))}. There’s no extra charge.`)
  }
  return { added: plan.length, team: here.s.name }
}

/** Withdraw a place that isn't paid yet. An unpaid invoice for it is cancelled, so the family can't pay for a place that's gone. */
export async function withdrawPlace(p: Payload, id: number) {
  const inv = (await p.findByID({ ...q, collection: 'tournament-invites', id, disableErrors: true })) as TournamentInvite | null
  if (!inv) throw new TournamentError('That invite no longer exists.')
  if (inv.status !== 'invited' && inv.status !== 'accepted') throw new TournamentError(inv.status === 'paid' ? 'This place is paid. Move the player to another team instead, or ask for a refund to be arranged first.' : 'Only invites waiting for a reply or payment can be withdrawn.')
  await p.update({ ...q, collection: 'tournament-invites', id, data: { status: 'withdrawn' } })
  let cancelled = false
  if (inv.invoice) {
    const invoice = await p.findByID({ ...q, collection: 'invoices', id: rel(inv.invoice)!, disableErrors: true })
    if (invoice && (invoice.status === 'sent' || invoice.status === 'draft')) {
      const { cancelInvoice } = await import('../invoices/service')
      await cancelInvoice(p, invoice.id)
      cancelled = true
    }
  }
  return { name: inv.playerName ?? 'Player', cancelled }
}

/**
 * Delete a team. Not while anyone is invited, waiting to pay or confirmed (move or withdraw them first).
 * A team nobody was ever invited to is deleted; one with old declined / expired / withdrawn invites is hidden
 * (kept for those records) and its join link turned off. Its team page is archived either way.
 */
export async function removeTeam(p: Payload, id: number, now = new Date()) {
  const { s, invites } = await teamOf(p, id)
  const active = invites.filter(isActive)
  if (active.length) throw new TournamentError(`${active.length} player${active.length === 1 ? ' is' : 's are'} still in ${s.name}. Move them to another team or withdraw them first.`)
  if (invites.length) await p.update({ ...q, collection: 'tournament-squads', id, data: { removedAt: now.toISOString(), joinOpen: false } })
  else await p.delete({ ...q, collection: 'tournament-squads', id })
  if (s.team) await p.update({ ...q, collection: 'teams', id: rel(s.team)!, data: { archived: true } }).catch(() => null)
  return { name: s.name }
}
