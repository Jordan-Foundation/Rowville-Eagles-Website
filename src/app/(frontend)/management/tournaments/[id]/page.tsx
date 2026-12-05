import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { birthYearOf, groupLabel } from '@/lib/age-groups'
import { joinUrl, openPlaces, squadCounts, squadLimit, tournamentPlayers } from '@/tournaments/service'
import type { TournamentSquad } from '@/payload-types'
import { addSquad, deleteSquad, invite, joinLinkAction, reinvite, updateSquad, updateTournament, withdrawInvite } from '../actions'
import { CopyText } from '@/components/CopyText'
import { TournamentFields } from '../Fields'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'RFA tournament', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black'
const LABEL: Record<string, string> = { invited: 'No response yet', accepted: 'Accepted — fee unpaid', paid: 'Confirmed', declined: 'Declined', expired: 'Expired', withdrawn: 'Withdrawn' }

export default async function TournamentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ squad?: string; years?: string; q?: string; who?: string; done?: string; error?: string }> }) {
  const { id } = await params
  await requireManagement(`/management/tournaments/${id}`)
  const sp = await searchParams
  const p = await payload()
  const t = await p.findByID({ collection: 'rfa-tournaments', id: Number(id), depth: 0, overrideAccess: true, disableErrors: true })
  if (!t) notFound()
  const [{ docs: squads }, { docs: invites }] = await Promise.all([
    p.find({ collection: 'tournament-squads', where: { tournament: { equals: t.id } }, sort: 'name', limit: 50, depth: 0, overrideAccess: true, pagination: false }),
    p.find({ collection: 'tournament-invites', where: { tournament: { equals: t.id } }, sort: 'playerName', limit: 2000, depth: 0, overrideAccess: true, pagination: false }),
  ])
  const active = (squads.find((s) => String(s.id) === sp.squad) ?? squads[0]) as TournamentSquad | undefined
  const inSquad = (s: TournamentSquad) => invites.filter((i) => (typeof i.squad === 'object' ? i.squad.id : i.squad) === s.id)
  const years = sp.years !== undefined ? sp.years.split(/[\s,]+/).map(Number).filter(Boolean) : ((active?.birthYears ?? []) as number[])
  const invitedIds = new Set(invites.map((i) => (typeof i.participant === 'object' ? i.participant.id : i.participant)))
  const { docs: coachUsers } = await p.find({ collection: 'users', where: { roles: { in: ['coach', 'admin', 'committee'] } }, sort: 'firstName', limit: 300, depth: 0, overrideAccess: true, pagination: false, select: { firstName: true, lastName: true, email: true } })
  const teamSlug = active?.team ? (await p.findByID({ collection: 'teams', id: typeof active.team === 'object' ? active.team.id : active.team, depth: 0, overrideAccess: true, disableErrors: true }))?.slug ?? null : null
  const who = sp.who === 'rfa' || sp.who === 'eagles' || sp.who === 'trials' ? sp.who : 'all'
  const players = active ? (await tournamentPlayers(p, { birthYears: years, q: sp.q, who })).filter((k) => !k.participantId || !inSquad(active).some((i) => (typeof i.participant === 'object' ? i.participant.id : i.participant) === k.participantId)) : []
  return (
    <div className="max-w-5xl space-y-10 pb-16">
      <header>
        <p><Link href="/management/tournaments" className="text-sm text-muted underline">← RFA tournaments</Link></p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">{t.name}</h1>
        <p className="mt-1 text-sm text-muted">{formatDate(t.startDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{t.venue ? ` · ${t.venue}` : ''} · RSVP by {formatDate(t.rsvpDeadline, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{t.fee ? ` · $${t.fee.toFixed(2)} fee` : ' · no fee'}</p>
      </header>
      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}

      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold uppercase">Squads</h2>
        {squads.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {squads.map((s) => {
              const c = squadCounts(inSquad(s))
              return (
                <Link key={s.id} href={`/management/tournaments/${t.id}?squad=${s.id}#squad-${s.id}`} aria-current={active?.id === s.id ? 'page' : undefined} className={`border p-4 ${active?.id === s.id ? 'border-mgmt-tint' : 'border-line'}`} data-squad={s.name}>
                  <p className="font-semibold">{s.name}</p>
                  <p className="mt-1 text-xs text-muted" data-counts={`${c.invited}|${c.accepted}|${c.declined}|${c.noResponse}`}>{c.invited} invited · {c.accepted} accepted{c.paid !== c.accepted ? ` (${c.paid} paid)` : ''} · {c.declined} declined · {c.noResponse} no response{c.expired ? ` · ${c.expired} expired` : ''}</p>
                  <p className="text-xs text-muted">{c.accepted} of {squadLimit(t, s)} places filled</p>
                </Link>
              )
            })}
          </div>
        )}
        <form action={addSquad} className="flex flex-wrap items-end gap-2 border border-line p-4" aria-label="Add a squad">
          <input type="hidden" name="tournament" value={t.id} />
          <label className="grid gap-1 text-xs text-muted">Squad name<input name="name" required placeholder="U11 Squad A" className={input} /></label>
          <label className="grid gap-1 text-xs text-muted">Years of birth<input name="birthYears" placeholder="2016, 2017" className={`${input} w-32`} /></label>
          <label className="grid gap-1 text-xs text-muted">Size (blank = {t.squadSize})<input name="limit" type="number" min={1} max={40} className={`${input} w-24`} /></label>
          <button className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]">Add squad</button>
        </form>
      </section>

      {active && (() => {
        const list = inSquad(active)
        const room = openPlaces(squadLimit(t, active), list)
        const expired = list.filter((i) => i.status === 'expired')
        const open = new Date(t.rsvpDeadline) > new Date()
        return (
          <section id={`squad-${active.id}`} className="space-y-5" aria-label={active.name}>
            <h2 className="font-display text-2xl font-semibold uppercase">{active.name}</h2>
            <div className="grid gap-4 lg:grid-cols-2">
              <form action={updateSquad} className="space-y-3 border border-line p-4" aria-label="Edit squad">
                <h3 className="font-semibold">Edit squad</h3>
                <input type="hidden" name="tournament" value={t.id} />
                <input type="hidden" name="squad" value={active.id} />
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1 text-xs text-muted">Squad name<input name="name" required defaultValue={active.name} className={input} /></label>
                  <label className="grid gap-1 text-xs text-muted">Years of birth<input name="birthYears" defaultValue={(active.birthYears ?? []).join(', ')} placeholder="any" className={`${input} w-32`} /></label>
                  <label className="grid gap-1 text-xs text-muted">Players (blank = {t.squadSize})<input name="limit" type="number" min={1} max={40} defaultValue={active.limit ?? ''} className={`${input} w-28`} /></label>
                </div>
                <label className="grid gap-1 text-xs text-muted">Coaches (team page: notices, fixtures, Team Chat) — hold Ctrl/⌘ to pick more than one
                  <select name="coaches" multiple size={5} defaultValue={(active.coaches ?? []).map((c) => String(typeof c === 'object' ? c.id : c))} className={`${input} h-auto py-1`}>
                    {coachUsers.map((c) => <option key={c.id} value={c.id}>{[c.firstName, c.lastName].filter(Boolean).join(' ') || c.email}</option>)}
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-4">
                  <button className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]">Save squad</button>
                  {teamSlug ? <Link href={`/teams/${teamSlug}`} className="text-sm underline" data-team-page>Open the team page →</Link> : <span className="text-xs text-muted">The team page is created when you save the squad or the first place is confirmed.</span>}
                </div>
              </form>
              <div className="space-y-3 border border-line p-4" data-join-link={active.joinOpen ? 'on' : 'off'}>
                <h3 className="font-semibold">Join link</h3>
                <p className="text-sm text-muted">Share it with a group (e.g. a team chat). Families open it, choose their player and take a place{t.fee ? ` (paying the $${t.fee.toFixed(2)} fee)` : ''} — until the squad is full or the RSVP deadline.{(active.birthYears ?? []).length ? ` Only players born in ${(active.birthYears ?? []).join(' or ')} can join.` : ''}</p>
                {active.joinOpen && active.joinToken ? (
                  <>
                    <CopyText value={joinUrl(active.joinToken)} />
                    <form action={joinLinkAction}><input type="hidden" name="tournament" value={t.id} /><input type="hidden" name="squad" value={active.id} /><button className="text-xs underline">Turn the link off</button></form>
                  </>
                ) : (
                  <form action={joinLinkAction}><input type="hidden" name="tournament" value={t.id} /><input type="hidden" name="squad" value={active.id} /><input type="hidden" name="open" value="on" /><button className={btn}>{active.joinToken ? 'Turn the link back on' : 'Create join link'}</button></form>
                )}
              </div>
            </div>
            {expired.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-line p-3" data-expired-bar>
                <p className="text-sm">{expired.length} invite{expired.length === 1 ? '' : 's'} expired{open ? '. Re-inviting sends the invite email and text again with a new link and the new reply-by date.' : ' — move the RSVP deadline later (Tournament details below) to re-invite.'}</p>
                {open && (
                  <form action={reinvite}>
                    <input type="hidden" name="tournament" value={t.id} />
                    <input type="hidden" name="squad" value={active.id} />
                    {expired.map((i) => <input key={i.id} type="hidden" name="invite" value={i.id} />)}
                    <button className={btn} disabled={expired.length > room} title={expired.length > room ? `Only ${room} place${room === 1 ? '' : 's'} left` : undefined}>Re-invite all expired ({expired.length})</button>
                  </form>
                )}
              </div>
            )}
            <div className="overflow-x-auto border border-line">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Player</th><th className="px-3 py-2 font-medium">Born</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium" /></tr></thead>
                <tbody className="divide-y divide-line">
                  {list.length ? list.map((i) => (
                    <tr key={i.id} data-invite={i.playerName} data-status={i.status}>
                      <td className="px-3 py-2">{i.playerName}</td>
                      <td className="px-3 py-2">{i.birthYear ?? ''}</td>
                      <td className="px-3 py-2">{LABEL[i.status] ?? i.status}{i.reminderAt && i.status === 'invited' ? ' · reminded' : ''}</td>
                      <td className="px-3 py-2 text-right">
                        {['invited', 'accepted'].includes(i.status) && <form action={withdrawInvite}><input type="hidden" name="tournament" value={t.id} /><input type="hidden" name="squad" value={active.id} /><input type="hidden" name="invite" value={i.id} /><button className="text-xs underline">Withdraw</button></form>}
                        {i.status === 'expired' && open && <form action={reinvite}><input type="hidden" name="tournament" value={t.id} /><input type="hidden" name="squad" value={active.id} /><input type="hidden" name="invite" value={i.id} /><button className="text-xs underline" disabled={!room} aria-label={`Re-invite ${i.playerName}`}>Re-invite</button></form>}
                      </td>
                    </tr>
                  )) : <tr><td colSpan={4} className="px-3 py-3 text-muted">Nobody invited yet. <form action={deleteSquad} className="inline"><input type="hidden" name="tournament" value={t.id} /><input type="hidden" name="squad" value={active.id} /><label className="ml-3 inline-flex items-center gap-1 text-xs"><input type="checkbox" required /> Remove {active.name}</label> <button className="text-xs underline">Remove squad</button></form></td></tr>}
                </tbody>
              </table>
            </div>

            <div className="border border-line p-4">
              <h3 className="font-semibold">Invite players <span className="text-sm font-normal text-muted">· {room} place{room === 1 ? '' : 's'} left to invite{list.some((i) => i.status === 'declined' || i.status === 'expired') ? ' (declined and expired places are free again)' : ''}</span></h3>
              <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="Filter players">
                <input type="hidden" name="squad" value={active.id} />
                <label className="grid gap-1 text-xs text-muted">Years of birth<input name="years" defaultValue={years.join(', ')} placeholder="any" className={`${input} w-36`} /></label>
                <label className="grid gap-1 text-xs text-muted">Name<input name="q" defaultValue={sp.q ?? ''} className={input} /></label>
                <label className="grid gap-1 text-xs text-muted">Players<select name="who" defaultValue={who} className={input}><option value="all">All players</option><option value="rfa">RFA players only</option><option value="eagles">Rowville Eagles players only</option><option value="trials">Eagles trial players only</option></select></label>
                <button className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]">Filter</button>
              </form>
              <form action={invite} className="mt-4 space-y-3" aria-label="Invite players">
                <input type="hidden" name="tournament" value={t.id} />
                <input type="hidden" name="squad" value={active.id} />
                {players.length ? (
                  <ul className="grid gap-1 sm:grid-cols-2">
                    {players.map((k) => {
                      const by = birthYearOf(k.dateOfBirth)
                      return (
                        <li key={k.key} data-invitable={k.key}><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="player" value={k.key} aria-label={`Invite ${k.firstName} ${k.lastName}`} /> {k.firstName} {k.lastName} <span className="text-xs text-muted">{by ? `${by} · ${groupLabel(by)}` : ''}{k.rfa ? ' · RFA' : ''}{k.eagles ? ' · Eagles' : ''}{k.trial ? ' · Trial' : ''}{k.participantId && invitedIds.has(k.participantId) ? ' · in another squad' : ''}</span></label></li>
                      )
                    })}
                  </ul>
                ) : <p className="text-sm text-muted">No players match.</p>}
                <button className={btn} disabled={!players.length || !room}>Invite ticked players</button>
              </form>
            </div>
          </section>
        )
      })()}

      <section className="border border-line p-5">
        <h2 className="font-display text-xl font-semibold uppercase">Tournament details</h2>
        <form action={updateTournament} className="mt-4 space-y-4" aria-label="Tournament details">
          <input type="hidden" name="id" value={t.id} />
          <TournamentFields t={t} />
          <button className={btn}>Save</button>
        </form>
      </section>
    </div>
  )
}
