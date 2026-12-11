import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { birthYearOf, groupLabel } from '@/lib/age-groups'
import { feeText, inviteFee, joinUrl, openPlaces, squadCounts, squadLimit, tournamentPlayers } from '@/tournaments/service'
import type { Team } from '@/payload-types'
import { CopyText } from '@/components/CopyText'
import { DownloadCsv } from '@/components/management/DownloadCsv'
import { ClearPossibleFinals, FixtureForm, FixtureTools, NoticeForm } from '@/app/(frontend)/teams/[slug]/TeamForms'
import { PossibleBadge } from '@/components/fixtures/PossibleBadge'
import { FixtureImport } from '../../../FixtureImport'
import { addNoCharge, createTeamPage, deleteSquad, invite, joinLinkAction, movePlayers, priceLinkAction, priceLinkOpenAction, reinvite, sendFirstGamesAction, setPrice, updateSquad, withdrawInvite } from '../../../actions'
import { confirmedFamilies, firstGames, firstGamesSms, gameLine } from '@/tournaments/first-games'
import { isQuietHour } from '@/lib/cron-context'
import { siteUrl } from '@/lib/payments'
import { loadTournament, relId, whenText } from '../../../data'
import { TEAM_TABS, contactPath, fixturesPath, tabOf, teamPath, tournamentPath } from '../../../paths'
import { inviteIssues } from '@/tournaments/contact'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Tournament team', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black'
const btn2 = 'min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]'
const LABEL: Record<string, string> = { invited: 'No response yet', accepted: 'Accepted, fee unpaid', paid: 'Confirmed', declined: 'Declined', expired: 'Expired', withdrawn: 'Withdrawn' }
const ORDER = ['paid', 'accepted', 'invited', 'expired', 'declined', 'withdrawn']

type SP = { tab?: string; years?: string; q?: string; who?: string; done?: string; error?: string }

/** One tournament team: its players, invites and join link, team page and settings. */
export default async function TournamentTeamPage({ params, searchParams }: { params: Promise<{ id: string; sid: string }>; searchParams: Promise<SP> }) {
  const { id, sid } = await params
  await requireManagement(teamPath(id, sid))
  const sp = await searchParams
  const tab = tabOf(sp.tab)
  const p = await payload()
  const data = await loadTournament(p, Number(id))
  const s = data?.teams.find((x) => x.id === Number(sid))
  if (!data || !s) notFound()
  const { t, teams, invites, inTeam } = data
  const list = [...inTeam(s)].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (a.playerName ?? '').localeCompare(b.playerName ?? ''))
  const c = squadCounts(list)
  const limit = squadLimit(t, s)
  const room = openPlaces(limit, list)
  const open = new Date(t.rsvpDeadline) > new Date()
  const ACTIVE = ['invited', 'accepted', 'paid']
  const teamName = (sq: unknown) => teams.find((x) => x.id === relId(sq))?.name ?? 'another team'
  /** Other teams at this tournament each player is in (invited, accepted or confirmed). */
  const alsoIn = new Map<number, string[]>()
  for (const i of invites) if (relId(i.squad) !== s.id && ACTIVE.includes(i.status) && teams.some((x) => x.id === relId(i.squad))) alsoIn.set(relId(i.participant)!, [...(alsoIn.get(relId(i.participant)!) ?? []), `${teamName(i.squad)}${i.status === 'paid' ? '' : ' (not confirmed)'}`])
  const team = s.team ? ((await p.findByID({ collection: 'teams', id: relId(s.team)!, depth: 0, overrideAccess: true, disableErrors: true })) as Team | null) : null
  const hidden = (
    <>
      <input type="hidden" name="tournament" value={t.id} />
      <input type="hidden" name="squad" value={s.id} />
    </>
  )

  return (
    <div className="max-w-5xl space-y-8 pb-16">
      <header>
        <p><Link href={tournamentPath(t.id)} className="text-sm text-muted underline">← {t.name}</Link></p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">{s.name}</h1>
        <p className="mt-1 text-sm text-muted">{t.name} · {whenText(t)}{(s.birthYears ?? []).length ? ` · born ${(s.birthYears ?? []).join(', ')}` : ''}</p>
        <p className="mt-1 text-sm" data-team-summary>{c.paid} of {limit} confirmed{c.accepted - c.paid ? ` · ${c.accepted - c.paid} still to pay` : ''}{c.noResponse ? ` · ${c.noResponse} waiting for a reply` : ''}{c.declined ? ` · ${c.declined} declined` : ''}{c.expired ? ` · ${c.expired} expired` : ''}</p>
        {teams.length > 1 && (
          <nav aria-label="Other teams" className="mt-3 flex flex-wrap gap-2 text-xs">
            {teams.map((x) => <Link key={x.id} href={teamPath(t.id, x.id, tab)} aria-current={x.id === s.id ? 'page' : undefined} className={`border px-3 py-1.5 ${x.id === s.id ? 'border-white text-ink' : 'border-line text-muted hover:text-ink'}`}>{x.name}</Link>)}
          </nav>
        )}
      </header>

      <nav aria-label="Team" className="flex flex-wrap gap-x-5 gap-y-2 border-b border-line text-sm">
        {TEAM_TABS.map((x) => (
          <Link key={x.key} href={teamPath(t.id, s.id, x.key)} aria-current={x.key === tab ? 'page' : undefined} className={`-mb-px border-b-2 pb-2 ${x.key === tab ? 'border-white font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`} data-tab={x.key}>{x.label}</Link>
        ))}
      </nav>

      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}

      {tab === 'players' && await (async () => {
        // Emails / texts that didn't get through (bounced, failed, texts off…) → orange warning on the row
        const issues = await inviteIssues(p, list)
        const expired = list.filter((i) => i.status === 'expired')
        const movable = list.filter((i) => ACTIVE.includes(i.status))
        const others = teams.filter((x) => x.id !== s.id)
        return (
          <section className="space-y-4" aria-label="Players">
            {expired.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-line p-3" data-expired-bar>
                <p className="text-sm">{expired.length} invite{expired.length === 1 ? '' : 's'} expired{open ? '. Re-inviting sends the invite email and text again with a new link and the new reply-by date.' : '. Move the RSVP deadline later (Tournament details) to re-invite.'}</p>
                {open && (
                  <form action={reinvite}>
                    {hidden}
                    {expired.map((i) => <input key={i.id} type="hidden" name="invite" value={i.id} />)}
                    <button className={btn} disabled={expired.length > room} title={expired.length > room ? `Only ${room} place${room === 1 ? '' : 's'} left` : undefined}>Re-invite all expired ({expired.length})</button>
                  </form>
                )}
              </div>
            )}
            <div className="overflow-x-auto border border-line">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th className="w-8 px-3 py-2 font-medium"><span className="sr-only">Tick to move</span></th><th className="px-3 py-2 font-medium">Player</th><th className="px-3 py-2 font-medium">Born</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium" /></tr></thead>
                <tbody className="divide-y divide-line">
                  {list.length ? list.map((i) => (
                    <tr key={i.id} data-invite={i.playerName} data-status={i.status}>
                      <td className="px-3 py-2">{ACTIVE.includes(i.status) && others.length > 0 && <input type="checkbox" name="invite" value={i.id} form="move-form" aria-label={`Tick ${i.playerName} to move`} />}</td>
                      <td className="px-3 py-2">{i.playerName}{alsoIn.has(relId(i.participant)!) && <span className="block text-xs text-muted" data-also-in>Also in {alsoIn.get(relId(i.participant)!)!.join(', ')}</span>}</td>
                      <td className="px-3 py-2">{i.birthYear ?? ''}</td>
                      <td className="px-3 py-2">{LABEL[i.status] ?? i.status}{i.reminderAt && i.status === 'invited' ? ' · reminded' : ''}{i.paidAt && i.status === 'paid' ? <span className="text-xs text-muted"> · {formatDate(i.paidAt, { day: 'numeric', month: 'short' })}</span> : null}{i.feeNote && <span className="block text-xs text-muted" data-fee-note>{i.feeNote}</span>}{i.price != null && !i.feeNote && <span className="block text-xs text-muted" data-special-price>Special price {feeText(t, i)}{i.joinLink ? ' · from their own link' : ''}</span>}</td>
                      <td className="px-3 py-2 text-right">
                        <span className="inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                        {issues.has(i.id) && <Link href={contactPath(t.id, s.id, i.id)} data-comms-warning className="inline-flex items-center gap-1 border border-amber-400/70 bg-amber-400/10 px-1.5 py-0.5 text-xs font-semibold text-amber-200" title={issues.get(i.id)!.map((x) => x.text).join('\n')} aria-label={`${i.playerName}: something didn’t get through. ${issues.get(i.id)!.map((x) => x.text).join('. ')}`}><span aria-hidden>⚠</span> Didn’t get through</Link>}
                        <Link href={contactPath(t.id, s.id, i.id)} className="text-xs underline" data-contact-link>Contact</Link>
                        {['invited', 'accepted', 'expired'].includes(i.status) && (
                          <details className="text-left" data-price-edit>
                            <summary className="cursor-pointer text-xs underline">Price</summary>
                            <form action={setPrice} className="mt-2 grid w-60 gap-2 border border-line p-2 text-xs">
                              {hidden}
                              <input type="hidden" name="invite" value={i.id} />
                              <input type="hidden" name="name" value={i.playerName ?? ''} />
                              <p className="text-muted">Now {feeText(t, i)}{i.price == null ? ' (usual fee)' : ''}.{i.status === 'accepted' ? ' Their unpaid invoice changes to match.' : ''}</p>
                              <label className="grid gap-1 text-muted">Special price (AUD)<input name="price" inputMode="decimal" defaultValue={i.price ?? ''} placeholder={inviteFee(t).toFixed(2)} aria-label={`Special price for ${i.playerName}`} className={input} /></label>
                              <label className="grid gap-1 text-muted">What it covers (the family sees this)<input name="priceNote" maxLength={120} defaultValue={i.priceNote ?? ''} placeholder="Saturday games only" className={input} /></label>
                              {i.price != null && <label className="flex items-center gap-2"><input type="checkbox" name="usual" /> Back to the usual fee ({feeText(t)})</label>}
                              {i.status !== 'expired' && <label className="flex items-center gap-2"><input type="checkbox" name="tell" defaultChecked /> {i.status === 'invited' ? 'Send the invite again with the new price' : 'Email the family the new amount'}</label>}
                              <button className={btn}>Save price</button>
                            </form>
                          </details>
                        )}
                        {['invited', 'accepted'].includes(i.status) && <form action={withdrawInvite}>{hidden}<input type="hidden" name="invite" value={i.id} /><button className="text-xs underline">Withdraw</button></form>}
                        {i.status === 'expired' && open && <form action={reinvite}>{hidden}<input type="hidden" name="invite" value={i.id} /><button className="text-xs underline" disabled={!room} aria-label={`Re-invite ${i.playerName}`}>Re-invite</button></form>}
                        </span>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={5} className="px-3 py-3 text-muted">Nobody invited yet. <Link href={teamPath(t.id, s.id, 'invite')} className="underline">Invite players</Link></td></tr>}
                </tbody>
              </table>
            </div>
            {movable.length > 0 && others.length > 0 && (
              <form id="move-form" action={movePlayers} className="flex flex-wrap items-end gap-3 border border-line p-3" aria-label="Move players">
                {hidden}
                <p className="w-full text-sm text-muted">Tick players above to move them to another team. Their place, payment and any invoice go with them; confirmed players move to the new team page.</p>
                <label className="grid gap-1 text-xs text-muted">Move ticked players to<select name="to" required defaultValue="" className={input}><option value="" disabled>Choose a team</option>{others.map((x) => <option key={x.id} value={x.id}>{x.name} ({openPlaces(squadLimit(t, x), inTeam(x))} place{openPlaces(squadLimit(t, x), inTeam(x)) === 1 ? '' : 's'} left)</option>)}</select></label>
                <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="tell" defaultChecked /> Email the families</label>
                <button className={btn}>Move players</button>
              </form>
            )}
            {movable.length > 0 && others.length === 0 && <p className="text-sm text-muted">To move players, first <Link href={tournamentPath(t.id)} className="underline">create another team</Link> at this tournament.</p>}
            {team && <DownloadCsv list="team-members" params={{ team: team.id }} label="Download confirmed players (CSV)" />}
          </section>
        )
      })()}

      {tab === 'invite' && await (async () => {
        const years = sp.years !== undefined ? sp.years.split(/[\s,]+/).map(Number).filter(Boolean) : ((s.birthYears ?? []) as number[])
        const who = sp.who === 'rfa' || sp.who === 'eagles' || sp.who === 'trials' ? sp.who : 'all'
        const here = new Set(list.map((i) => relId(i.participant)))
        const paidElsewhere = new Set(invites.filter((i) => relId(i.squad) !== s.id && i.status === 'paid' && teams.some((x) => x.id === relId(i.squad))).map((i) => relId(i.participant)))
        // One row per child: a child is hidden once any of their player records is in this team
        const ids = (k: { participantId: number | null; sameAs: number[] }) => (k.participantId ? [k.participantId, ...k.sameAs] : [])
        const players = (await tournamentPlayers(p, { birthYears: years, q: sp.q, who, tournament: t.id })).filter((k) => !ids(k).some((x) => here.has(x)))
        const combined = players.filter((k) => k.sameAs.length).length
        return (
          <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]" aria-label="Invite players">
            <div className="border border-line p-4">
              <h2 className="font-semibold">Invite players <span className="text-sm font-normal text-muted">· {room} place{room === 1 ? '' : 's'} left to invite{list.some((i) => i.status === 'declined' || i.status === 'expired') ? ' (declined and expired places are free again)' : ''}</span></h2>
              <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="Filter players">
                <input type="hidden" name="tab" value="invite" />
                <label className="grid gap-1 text-xs text-muted">Years of birth<input name="years" defaultValue={years.join(', ')} placeholder="any" className={`${input} w-36`} /></label>
                <label className="grid gap-1 text-xs text-muted">Name<input name="q" defaultValue={sp.q ?? ''} className={input} /></label>
                <label className="grid gap-1 text-xs text-muted">Players<select name="who" defaultValue={who} className={input}><option value="all">All players</option><option value="rfa">RFA players only</option><option value="eagles">Rowville Eagles players only</option><option value="trials">Eagles trial players only</option></select></label>
                <button className={btn2}>Filter</button>
              </form>
              {combined > 0 && <p className="mt-3 text-xs text-muted" data-combined={combined}>{combined} {combined === 1 ? 'child has' : 'children have'} more than one player record, so {combined === 1 ? 'they’re' : 'they’re each'} shown once (marked “records”) and get one invite. <Link href="/management/players/duplicates" className="underline">Review possible duplicates</Link></p>}
              <form action={invite} className="mt-4 space-y-3" aria-label="Invite ticked players">
                {hidden}
                {players.length ? (
                  <ul className="grid gap-1 sm:grid-cols-2">
                    {players.map((k) => {
                      const by = birthYearOf(k.dateOfBirth)
                      const other = [...new Set(ids(k).flatMap((x) => alsoIn.get(x) ?? []))].join(', ') || undefined
                      return (
                        <li key={k.key} data-invitable={k.key} data-paid-elsewhere={ids(k).some((x) => paidElsewhere.has(x)) ? '' : undefined} data-records={k.sameAs.length + 1}><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="player" value={k.key} aria-label={`Invite ${k.firstName} ${k.lastName}`} /> {k.firstName} {k.lastName} <span className="text-xs text-muted">{by ? `${by} · ${groupLabel(by)}` : ''}{k.rfa ? ' · RFA' : ''}{k.eagles ? ' · Eagles' : ''}{k.trial ? ' · Trial' : ''}{other ? ` · in ${other}` : ''}</span>{k.sameAs.length > 0 && <span className="border border-line px-1.5 text-[11px] text-muted" title="This child has more than one player record (e.g. added by two parents). They’re shown once and get one invite.">{k.sameAs.length + 1} records</span>}</label></li>
                      )
                    })}
                  </ul>
                ) : <p className="text-sm text-muted">No players match.</p>}
                <details className="border border-line p-3" data-special-price-invite>
                  <summary className="cursor-pointer text-sm font-semibold">Special price (optional), e.g. for players who can only come some days</summary>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <label className="grid gap-1 text-xs text-muted">Price for the ticked players (AUD)<input name="price" inputMode="decimal" placeholder={inviteFee(t).toFixed(2)} className={`${input} w-32`} /></label>
                    <label className="grid gap-1 text-xs text-muted">What it covers (the family sees this)<input name="priceNote" maxLength={120} placeholder="Saturday games only" className={`${input} w-64`} /></label>
                  </div>
                  <p className="mt-2 text-xs text-muted">Leave blank to charge the usual {feeText(t)}. The special price goes to every player you tick, so invite players paying the usual fee separately. You can also change a player’s price later on the Players tab.</p>
                </details>
                <div className="flex flex-wrap gap-2">
                  <button className={btn} disabled={!players.length || !room || !open}>Invite ticked players</button>
                  {players.some((k) => ids(k).some((x) => paidElsewhere.has(x))) && <button formAction={addNoCharge} className={btn2} disabled={!room}>Add with no extra charge</button>}
                </div>
                <p className="text-xs text-muted">Players already in another team here: “Invite ticked players” sends a normal invite, so they pay this team’s fee as well. “Add with no extra charge” is for players confirmed (paid) in another team: they’re confirmed in this team straight away without paying again, and their family is emailed.</p>
                {!open && <p className="text-xs text-muted">The RSVP deadline has passed. Move it later in Tournament details to invite more players.</p>}
              </form>
            </div>
            <div className="space-y-6 self-start">
            <aside className="space-y-3 border border-line p-4" data-join-link={s.joinOpen ? 'on' : 'off'}>
              <h2 className="font-semibold">Join link</h2>
              <p className="text-sm text-muted">Share it with a group (e.g. a team chat). Families open it, choose their player and take a place{t.fee ? ` (paying the $${t.fee.toFixed(2)} fee)` : ''}, until the team is full or the RSVP deadline.{(s.birthYears ?? []).length ? ` Only players born in ${(s.birthYears ?? []).join(' or ')} can join.` : ''}</p>
              {s.joinOpen && s.joinToken ? (
                <>
                  <CopyText value={joinUrl(s.joinToken)} />
                  <form action={joinLinkAction}>{hidden}<button className="text-xs underline">Turn the link off</button></form>
                </>
              ) : (
                <form action={joinLinkAction}>{hidden}<input type="hidden" name="open" value="on" /><button className={btn}>{s.joinToken ? 'Turn the link back on' : 'Create join link'}</button></form>
              )}
            </aside>
            <aside className="space-y-3 border border-line p-4" aria-label="Special price links" data-price-links>
              <h2 className="font-semibold">Special price link for one player</h2>
              <p className="text-sm text-muted">For a player who isn’t in the system yet (no account), e.g. coming only some days. The family opens their link, adds their details and pays your price. Each link works once.</p>
              {(s.priceLinks ?? []).length > 0 && (
                <ul className="divide-y divide-line border-y border-line text-sm">
                  {(s.priceLinks ?? []).map((l) => {
                    const used = inTeam(s).find((i) => i.joinLink === l.token && ACTIVE.includes(i.status))
                    const name = `${l.firstName} ${l.lastName}`
                    return (
                      <li key={l.token} className="space-y-2 py-3" data-price-link={name} data-link-state={used ? 'used' : l.open ? 'open' : 'off'}>
                        <p><strong>{name}</strong> · {feeText(t, l)}</p>
                        <p className="text-xs text-muted">{used ? `Used: ${used.playerName} · ${LABEL[used.status] ?? used.status}` : l.open ? `Not used yet${l.sentAt ? ` · sent to ${[l.email, l.mobile].filter(Boolean).join(' and ')} on ${formatDate(l.sentAt, { day: 'numeric', month: 'short' })}` : ''}` : 'Turned off'}</p>
                        {!used && l.open && <CopyText value={joinUrl(l.token)} />}
                        {!used && <form action={priceLinkOpenAction}>{hidden}<input type="hidden" name="token" value={l.token} /><input type="hidden" name="name" value={name} />{l.open ? <button className="text-xs underline">Turn this link off</button> : <><input type="hidden" name="open" value="on" /><button className="text-xs underline">Turn it back on</button></>}</form>}
                      </li>
                    )
                  })}
                </ul>
              )}
              {open && room > 0 ? (
                <form action={priceLinkAction} className="grid gap-2 text-xs" aria-label="Make a special price link">
                  {hidden}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-muted">Player first name<input name="firstName" required className={`${input} w-full min-w-0`} /></label>
                    <label className="grid gap-1 text-muted">Player last name<input name="lastName" required className={`${input} w-full min-w-0`} /></label>
                  </div>
                  <label className="grid gap-1 text-muted">Price (AUD)<input name="price" required inputMode="decimal" placeholder={inviteFee(t).toFixed(2)} className={`${input} w-full min-w-0`} /></label>
                  <label className="grid gap-1 text-muted">What it covers (the family sees this)<input name="priceNote" maxLength={120} placeholder="Saturday games only" className={`${input} w-full min-w-0`} /></label>
                  <p className="text-muted">Send it to (optional; or copy the link and send it yourself):</p>
                  <label className="grid gap-1 text-muted">Parent’s email<input name="email" type="email" className={`${input} w-full min-w-0`} /></label>
                  <label className="grid gap-1 text-muted">Parent’s mobile<input name="mobile" type="tel" placeholder="0412 345 678" className={`${input} w-full min-w-0`} /></label>
                  <button className={btn}>Make the link</button>
                </form>
              ) : <p className="text-xs text-muted">{!open ? 'The RSVP deadline has passed. Move it later in Tournament details to make a link.' : `${s.name} is full.`}</p>}
            </aside>
            </div>
          </section>
        )
      })()}

      {tab === 'fixtures' && (
        <section className="space-y-6" aria-label="Fixtures">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">Games go on the team page for families and coaches, who can add them to their phone calendars.</p>
            <Link href={fixturesPath(t.id)} className="text-sm underline" data-all-fixtures>All fixtures for {t.name}</Link>
          </div>
          {(() => {
            // Send the first day's games to every confirmed family (email + text + app notification)
            const fg = team ? firstGames(team.fixtures) : null
            const families = confirmedFamilies(list).size
            const quiet = isQuietHour(new Date())
            return (
              <div className="border border-line p-4" data-first-games>
                <h2 className="font-semibold">Send the first games to families</h2>
                {!fg ? (
                  <p className="mt-1 text-sm text-muted">Once the fixtures are on the team page, you can send every confirmed family their first games by email, text and app notification.</p>
                ) : (
                  <form action={sendFirstGamesAction} className="mt-3 space-y-3">
                    {hidden}
                    {s.firstGamesSentAt && <input type="hidden" name="sent" value="1" />}
                    <div className="border border-line p-3 text-sm" data-first-games-preview>
                      <p className="font-semibold">{fg.label}{t.arrivalTime ? <span className="font-normal text-muted"> · {t.arrivalTime}</span> : null}</p>
                      <ul className="mt-1 space-y-0.5">{fg.games.map((g, n) => <li key={n}>{gameLine(g)}</li>)}</ul>
                    </div>
                    <p className="text-sm text-muted">Goes to the {families} confirmed famil{families === 1 ? 'y' : 'ies'} (parents and second logins). The email links to the team page and to a short guide on using the team page (fixtures, messages, Team Chat) and adding the app for notifications. <Link href="/tournaments/team-guide" className="underline" target="_blank">See the guide</Link></p>
                    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                      <label className="flex items-center gap-2"><input type="checkbox" name="email" defaultChecked /> Email</label>
                      <label className="flex items-center gap-2"><input type="checkbox" name="sms" defaultChecked /> Text</label>
                      <label className="flex items-center gap-2"><input type="checkbox" name="push" defaultChecked /> App notification</label>
                    </div>
                    <label className="grid gap-1 text-xs text-muted">Anything to add to the email (optional)<textarea name="note" rows={2} maxLength={600} placeholder="e.g. Please wear the white kit for the first game" className={`${input} py-2`} /></label>
                    <details className="text-xs text-muted"><summary className="cursor-pointer">The text message</summary><p className="mt-2 whitespace-pre-wrap border border-line p-2" data-first-games-sms>{firstGamesSms({ team: s.name, day: fg.short, games: fg.games, arrive: t.arrivalTime, url: `${siteUrl()}/teams/${team!.slug}` })}</p></details>
                    {s.firstGamesSentAt && <p className="text-sm" data-first-games-sent>Sent {formatDate(s.firstGamesSentAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} to {s.firstGamesSent}. <label className="ml-2 inline-flex items-center gap-2"><input type="checkbox" name="again" /> Send again</label></p>}
                    {quiet && <p className="text-xs text-amber-200" data-first-games-quiet>It’s between 9pm and 9am, so these will be held and go out at 9am.</p>}
                    <button className={btn} disabled={!families}>{families ? `Send to ${families} famil${families === 1 ? 'y' : 'ies'}` : 'No confirmed players yet'}</button>
                  </form>
                )}
              </div>
            )
          })()}
          <div className="border border-line p-4">
            <h2 className="mb-3 font-semibold">Upload fixtures from Excel</h2>
            <FixtureImport tournament={t.id} squad={s.id} existing={(team?.fixtures ?? []).length} />
          </div>
          {team ? (
            <div className="border border-line p-4">
              <h2 className="font-semibold">{s.name} fixtures <span className="text-sm font-normal text-muted">· {(team.fixtures ?? []).length}</span></h2>
              {(team.fixtures ?? []).length ? (
                <ul className="mt-3 divide-y divide-line text-sm" data-team-fixtures>
                  {(team.fixtures ?? []).map((f) => (
                    <li key={f.id} data-fixture={f.opponent} data-possible-final={f.possible ? '' : undefined} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span><strong>{formatDate(f.startsAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</strong> · {f.possible ? <>{f.round || 'Final'}: {f.opponent}</> : <>vs {f.opponent}{f.round ? <span className="text-muted"> · {f.round}</span> : null}</>}{f.venue ? <span className="text-muted"> · {f.venue}</span> : null}{f.possible && <PossibleBadge short />}</span>
                      <FixtureTools slug={team.slug} id={f.id!} result={f.result} possible={f.possible} />
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-sm text-muted">No fixtures yet. Families see “Fixtures not yet released”.</p>}
              {(team.fixtures ?? []).some((f) => f.possible) && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
                  <span className="text-muted">After the group games: “We’re in” makes a final a normal game; “Didn’t qualify” removes it.</span>
                  <ClearPossibleFinals slug={team.slug} count={(team.fixtures ?? []).filter((f) => f.possible).length} />
                </div>
              )}
              <div className="mt-4 border-t border-line pt-4">
                <h3 className="mb-2 text-sm font-semibold">Add one game</h3>
                <FixtureForm slug={team.slug} />
              </div>
            </div>
          ) : (
            <form action={createTeamPage} className="flex flex-wrap items-center justify-between gap-3 border border-line p-4">
              {hidden}
              <p className="text-sm text-muted">This team doesn’t have a team page yet. Uploading fixtures makes one, or create it now.</p>
              <button className={btn}>Create the team page</button>
            </form>
          )}
        </section>
      )}

      {tab === 'page' && (
        <section className="space-y-4" aria-label="Team page">
          {team ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 border border-line p-4">
                <p className="max-w-xl text-sm text-muted">The team page is what families and coaches see: notices, fixtures, tournament info and Team Chat. You can post, edit and moderate everything there.{team.archived ? ' It is archived, so families can’t see it.' : ''}</p>
                <Link href={`/teams/${team.slug}`} className={`${btn} inline-flex items-center`} data-team-page>Open the team page</Link>
              </div>
              <div className="border border-line p-4">
                <h2 className="mb-3 font-semibold">Post a notice</h2>
                <NoticeForm slug={team.slug} families={new Set(list.filter((i) => i.status === 'paid').map((i) => relId(i.account))).size} />
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <li><Link href={`/management/broadcast?to=team:${team.id}`} className="underline">Email these families</Link></li>
                <li><Link href={`/management/teams/${team.id}`} className="underline">Team page sections and fixtures link</Link></li>
                <li><Link href={`/admin/collections/teams/${team.id}`} className="text-muted underline">More in the admin (photo, tournament info)</Link></li>
              </ul>
            </>
          ) : (
            <form action={createTeamPage} className="flex flex-wrap items-center justify-between gap-3 border border-line p-4">
              {hidden}
              <p className="text-sm text-muted">This team doesn’t have a team page yet.</p>
              <button className={btn}>Create the team page</button>
            </form>
          )}
        </section>
      )}

      {tab === 'settings' && await (async () => {
        const { docs: coachUsers } = await p.find({ collection: 'users', where: { roles: { in: ['coach', 'admin', 'committee'] } }, sort: 'firstName', limit: 300, depth: 0, overrideAccess: true, pagination: false, select: { firstName: true, lastName: true, email: true } })
        const coaches = new Set((s.coaches ?? []).map((x) => relId(x)))
        return (
          <section className="space-y-6" aria-label="Settings">
            <form action={updateSquad} className="space-y-4 border border-line p-4" aria-label="Edit team">
              {hidden}
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs text-muted">Team name<input name="name" required defaultValue={s.name} className={input} /></label>
                <label className="grid gap-1 text-xs text-muted">Years of birth<input name="birthYears" defaultValue={(s.birthYears ?? []).join(', ')} placeholder="any" className={`${input} w-32`} /></label>
                <label className="grid gap-1 text-xs text-muted">Players (blank = {t.squadSize})<input name="limit" type="number" min={1} max={40} defaultValue={s.limit ?? ''} className={`${input} w-28`} /></label>
              </div>
              <fieldset className="text-sm">
                <legend className="text-xs text-muted">Coaches (they can post notices, edit fixtures and run Team Chat on the team page)</legend>
                <div className="mt-2 grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
                  {coachUsers.map((u) => <label key={u.id} className="flex items-center gap-2"><input type="checkbox" name="coaches" value={u.id} defaultChecked={coaches.has(u.id)} /> {[u.firstName, u.lastName].filter(Boolean).join(' ') || u.email}</label>)}
                </div>
              </fieldset>
              <button className={btn}>Save team</button>
            </form>
            <div className="border border-line p-4">
              <h2 className="font-semibold">Delete team</h2>
              {list.some((i) => ACTIVE.includes(i.status)) ? (
                <p className="mt-1 text-sm text-muted" data-delete-blocked>{list.filter((i) => ACTIVE.includes(i.status)).length} player{list.filter((i) => ACTIVE.includes(i.status)).length === 1 ? ' is' : 's are'} still in {s.name}. To delete it, first <Link href={teamPath(t.id, s.id)} className="underline">move them to another team</Link> (confirmed players keep their place and payment), or withdraw players who haven’t paid.</p>
              ) : (
                <form action={deleteSquad} className="mt-2 flex flex-wrap items-center gap-3">
                  {hidden}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" required /> Delete {s.name} (its team page is archived{list.length ? '; old declined and withdrawn invites are kept' : ''})</label>
                  <button className={btn2}>Delete team</button>
                </form>
              )}
            </div>
          </section>
        )
      })()}
    </div>
  )
}
