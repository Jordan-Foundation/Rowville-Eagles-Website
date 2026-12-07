import { ReflectionsCard } from './ReflectionsCard'
import { PendingPlayerFields } from '@/components/forms/PendingPlayerFields'
import { completeDetailsAction } from './pending-actions'
import { GuideLink } from '@/components/GuideLink'
import { academyBrand } from '@/academy/brand'
import Link from 'next/link'
import { localToUtc, localYmd } from '@/lib/time'
import { weekdayOf } from '@/academy/training-day'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { payload, formatAUD, formatDate } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import type { AcademyBooking, AcademyCoach, Program, Team } from '@/payload-types'
import { LogoutButton } from './LogoutButton'
import { bookingKindLabel, bookingTitle, sessionPayment } from '@/academy/session-view'
import { creditStateFor } from '@/academy/credits'
import { getAgeRules } from '@/lib/age-rules'
import { SelectionList } from '@/selections/SelectionList'
import { TermList } from '@/academy/terms/TermList'
import { myTeams } from '@/teams/service'
import { TeamCards } from '@/teams/TeamCards'
import { inbox } from '@/messaging/service'
import { homeFor } from '@/lib/home'
import { graceDaysLeft } from '@/academy/pdr/manage-rules'
import { invoiceLink } from '@/invoices/service'
import { appPageMetadata, appViewer } from '@/lib/app-viewer'
import { APP } from '@/lib/app-brand'
import { appProgress } from '@/lib/app-install'
import { AppTaskCard } from '@/components/app/AppTaskCard'
import { pendingSurveys, surveyHref } from '@/selections/prefs'

export const dynamic = 'force-dynamic'
export const generateMetadata = (): Promise<Metadata> => appPageMetadata({ title: 'My account', robots: { index: false } })

const orderStatus: Record<string, string> = { paid: 'Being prepared', ready: 'Ready to collect', completed: 'Collected / sent', cancelled: 'Cancelled', refunded: 'Refunded' }
const tagLabel = { rowville: 'Rowville player', rfa: 'RFA', 'foundation-plus': 'Foundation+ player' } as const

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ welcome?: string; view?: string; details?: string; detailsError?: string }> }) {
  const user = await currentUser()
  if (!user) redirect('/login?next=/account')
  const { welcome, view, details, detailsError } = await searchParams
  const needNumbers = user ? await (await import('@/numbers/service')).familyNeedsNumbers(await payload(), user.id) : []
  const waitingPlayers = (await (await import('@/imports/run')).pendingPlayersFor(await payload(), user.id).catch(() => [])).map((x) => ({ key: x.key, first: x.first, last: x.last }))
  // Management and coaches land on their own dashboard; their family page is one click away (?view=family)
  const home = homeFor(user)
  if (home !== '/account' && view !== 'family') redirect(home)
  const p = await payload()
  const tournaments = user ? await (await import('@/tournaments/service')).familyTournaments(p, user.id).catch(() => []) : []
  const familyUnread = (await inbox(p, { user, side: 'family' })).filter((x) => x.unread).length
  const [participants, bookings, academy, plans] = await Promise.all([
    p.find({ pagination: false, collection: 'participants', where: { account: { equals: user.id } }, depth: 1, limit: 50, overrideAccess: true }),
    p.find({ pagination: false, collection: 'bookings', where: { account: { equals: user.id }, status: { equals: 'paid' } }, depth: 1, limit: 100, sort: '-createdAt', overrideAccess: true }),
    // Foundation Academy 1-on-1 and small group sessions (one row per session)
    p.find({ pagination: false, collection: 'academy-sessions', where: { account: { equals: user.id }, status: { in: ['scheduled', 'completed', 'no_show'] } }, depth: 2, limit: 300, sort: 'startsAt', overrideAccess: true }),
    // Weekly payment plans that need attention
    p.find({ pagination: false, collection: 'academy-bookings', where: { account: { equals: user.id }, paymentMode: { equals: 'weekly' }, status: { equals: 'payment_failed' } }, depth: 1, limit: 20, overrideAccess: true }),
  ])

  const { docs: orders } = await p.find({ pagination: false, collection: 'orders', where: { account: { equals: user.id }, status: { not_equals: 'pending' } }, sort: '-createdAt', limit: 20, depth: 0, overrideAccess: true })
  const credits = await creditStateFor(p, user.id)
  const teams = await myTeams(p, user)
  const [{ docs: selections }, rules, { docs: termRegs }] = await Promise.all([
    p.find({ pagination: false, collection: 'selection-entries', where: { account: { equals: user.id }, status: { not_in: ['withdrawn', 'closed', 'released'] } }, sort: '-createdAt', depth: 2, limit: 50, overrideAccess: true }),
    getAgeRules(p),
    p.find({ pagination: false, collection: 'academy-registrations', where: { account: { equals: user.id }, status: { not_equals: 'cancelled' } }, sort: '-createdAt', depth: 2, limit: 50, overrideAccess: true }),
  ])
  const credit = credits.available
  // Rowville offers that came through selections show in "Trials & selections" with their own button
  const offeredBySelection = new Set(selections.filter((e) => e.status === 'offered').map((e) => (typeof e.participant === 'object' ? e.participant?.id : e.participant)))
  const pendingOffers = participants.docs.filter((x) => x.registrationOffer?.status === 'offered' && x.registrationOffer.program && !offeredBySelection.has(x.id))
  // Foundation+ plans whose card payment failed (still in the grace period)
  // Invoices from the club or the academy still to pay (sent ones only — drafts aren't shown)
  const { docs: invoices } = await p.find({ collection: 'invoices', where: { account: { equals: user.id }, status: { equals: 'sent' } }, sort: 'dueDate', limit: 20, pagination: false, depth: 0, overrideAccess: true, showHiddenFields: true })
  const fplusPastDue = participants.docs.filter((x) => ['past_due', 'unpaid'].includes(x.pdr?.subscriptionStatus ?? '') && x.pdr?.tier && x.pdr.tier !== 'free')
  const now = Date.now()
  type Item = { key: string; date: string | null; title: string; detail: string; badge: 'RFA' | 'Club'; status?: string; href?: string }
  const clubItems: Item[] = bookings.docs
    .map((b) => {
      const prog = b.program as Program
      const date = b.sessionStart || prog.startDate || null
      return { b, prog, date }
    })
    .filter((x) => !x.date || new Date(x.prog.endDate || x.date).getTime() >= now)
    .map(({ b, prog, date }) => ({
      key: `b${b.id}`,
      date,
      title: b.bookingType === 'trial' ? `Trial — ${prog.title}` : prog.title,
      detail: [b.player?.teamName || b.player?.firstName, b.sessionStart && formatDate(b.sessionStart, { hour: 'numeric', minute: '2-digit' }), prog.location].filter(Boolean).join(' · '),
      badge: b.payee === 'academy' ? 'RFA' : 'Club',
      href: b.reference ? `/account/bookings/${b.reference}` : undefined,
    }))
  const sessionItems = academy.docs.map((s) => {
    const booking = s.booking as AcademyBooking
    const coach = s.coach as AcademyCoach
    const cover = s.needsCover ? (s.coverCoach && typeof s.coverCoach === 'object' ? ` · cover: ${s.coverCoach.displayName}` : ' · replacement coach being arranged') : ''
    const paid = sessionPayment(s, booking).label.toLowerCase()
    return {
      key: `s${s.id}`,
      date: s.startsAt,
      title: bookingTitle(booking, coach.displayName),
      detail: [booking.player.firstName, formatDate(s.startsAt, { hour: 'numeric', minute: '2-digit' }), booking.kind === 'group' && booking.term && typeof booking.term === 'object' ? booking.term.location : null, paid].filter(Boolean).join(' · ') + cover,
      badge: 'RFA' as const,
      status: s.status,
      href: `/account/bookings/${booking.reference}`,
    }
  })
  // Team life: each team's next training and next fixture (the family's own teams, not ones they coach)
  const teamItems: Item[] = []
  for (const { team: t, players, coach } of teams) {
    if (coach && !players.length) continue
    const nextFixture = (t.fixtures ?? []).filter((f) => !f.possible && Date.parse(f.startsAt) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]
    if (nextFixture) teamItems.push({ key: `f${t.id}`, date: nextFixture.startsAt, title: `${t.name} vs ${nextFixture.opponent}`, detail: [players.join(', '), formatDate(nextFixture.startsAt, { hour: 'numeric', minute: '2-digit' }), nextFixture.venue].filter(Boolean).join(' · '), badge: 'Club', href: `/teams/${t.slug}#fixtures` })
    const next = (t.training ?? [])
      .flatMap((tr) => Array.from({ length: 8 }, (_, d) => { const ymd = localYmd(new Date(now + d * 86_400_000)); return weekdayOf(ymd) === tr.day ? { tr, at: localToUtc(ymd, tr.start) } : null }).filter((x): x is { tr: (typeof tr); at: Date } => Boolean(x && x.at.getTime() >= now - 60 * 60_000)))
      .sort((a, b) => a.at.getTime() - b.at.getTime())[0]
    if (next) teamItems.push({ key: `t${t.id}`, date: next.at.toISOString(), title: `${t.name} training`, detail: [players.join(', '), formatDate(next.at.toISOString(), { hour: 'numeric', minute: '2-digit' }), next.tr.location].filter(Boolean).join(' · '), badge: 'Club', href: `/teams/${t.slug}#training` })
  }
  // What each child is in (team, Academy group, upcoming bookings) for the Players list
  const { docs: kidMembers } = await p.find({ pagination: false, collection: 'team-members', where: { account: { equals: user.id }, active: { equals: true } }, depth: 1, limit: 100, overrideAccess: true, select: { participant: true, team: true } })
  const inWhat = new Map<number, string[]>()
  const add = (id: number | null | undefined, label: string) => { if (id) inWhat.set(id, [...new Set([...(inWhat.get(id) ?? []), label])]) }
  for (const m of kidMembers) if (typeof m.team === 'object' && !m.team.archived) add(typeof m.participant === 'object' ? m.participant.id : m.participant, m.team.name)
  for (const r of termRegs) if (r.status === 'paid' || r.status === 'offered') add(typeof r.participant === 'object' ? r.participant?.id : r.participant, `${typeof r.program === 'object' ? r.program.title : 'Academy term'}${r.status === 'offered' ? ' (offer)' : ''}`)
  for (const b of bookings.docs) if (!b.program || typeof b.program !== 'object' || !b.program.endDate || Date.parse(b.program.endDate) >= now) add(typeof b.participant === 'object' ? b.participant?.id : b.participant, typeof b.program === 'object' ? b.program.title : 'Booking')
  for (const sx of academy.docs) if (Date.parse(sx.startsAt) >= now) add(typeof (sx.booking as AcademyBooking).participant === 'object' ? ((sx.booking as AcademyBooking).participant as { id: number }).id : ((sx.booking as AcademyBooking).participant as number), bookingKindLabel(sx.booking as AcademyBooking))
  const upcoming = [...clubItems, ...teamItems, ...sessionItems.filter((i) => new Date(i.date).getTime() >= now)].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
  const past = sessionItems.filter((i) => new Date(i.date).getTime() < now).reverse()

  const { brand: appBrand, user: login } = await appViewer()
  const surveys = await pendingSurveys(p, user.id)
  // Registration payment plans (see /plans/<link>)
  const { docs: regPlans } = await p.find({ collection: 'payment-plans', where: { account: { equals: user.id }, status: { in: ['active', 'overdue', 'paused'] } }, limit: 10, depth: 0, overrideAccess: true, showHiddenFields: true, pagination: false })
  const appState = appProgress(login ?? user)
  return (
    <div className="container-x py-14">
      {home !== '/account' && (
        <p className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-5 py-3 text-sm">
          <span>You’re viewing your family’s page.</span>
          <Link href={home} className="font-semibold underline">← Back to my {home === '/management' ? 'Management' : 'Coach'} dashboard</Link>
        </p>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow !text-brand">My account</p>
          <h1 className="mt-2 font-[family-name:var(--font-barlow)] text-5xl font-extrabold uppercase">Hi {login?.firstName || user.firstName || 'there'}<GuideLink section="your-home-screen" /></h1>
        </div>
        <LogoutButton />
      </div>
      {welcome && <p className="mt-6 rounded-xl border border-accent bg-accent/10 px-5 py-4">Your account is ready. Welcome to the Eagles!</p>}
      {details && <p role="status" className="mt-6 rounded-xl border border-accent bg-accent/10 px-5 py-4" data-details-saved>Thanks — {Number(details) === 1 ? 'your player is' : 'your players are'} all set up.</p>}
      {waitingPlayers.length > 0 && (
        <form action={completeDetailsAction} className="mt-6 space-y-4 rounded-2xl border-2 border-accent p-6" data-details-card>
          <p className="font-semibold">Action needed: finish setting up {waitingPlayers.map((x) => x.first).join(' and ')}</p>
          {detailsError && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700">{detailsError}</p>}
          <PendingPlayerFields players={waitingPlayers} />
          <button className="rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink hover:brightness-110">Save details</button>
        </form>
      )}
      <AppTaskCard appName={APP[appBrand].name} installed={appState.installed} push={appState.push} show={appState.showCard} />
      {surveys.length > 0 && (
        <div className="mt-6 rounded-xl border-2 border-accent bg-accent/10 px-5 py-4" data-prefs-banner>
          <p className="font-semibold">Tell us your preferred training nights and game day</p>
          <p className="mt-1 flex flex-wrap gap-3 text-sm">{surveys.map((s) => <Link key={s.ref} href={surveyHref(s.ref)} className="font-semibold underline">Answer for {s.name} →</Link>)}</p>
        </div>
      )}
      {(() => {
        // Full year: a later term's day(s) to choose (one card line per child and term)
        const picks = termRegs.filter((r) => r.fullYear && r.yearPick === 'waiting' && r.pickOpenedAt && !(r.pairedWith && (typeof r.pairedWith === 'object' ? r.pairedWith.id : r.pairedWith) < r.id))
        if (!picks.length) return null
        return (
          <div className="mt-6 rounded-xl border-2 border-accent bg-accent/10 px-5 py-4" data-pick-banner>
            <p className="font-semibold">Choose next term’s training {picks.some((r) => r.nights === '2') ? 'days' : 'day'}</p>
            <p className="mt-1 flex flex-wrap gap-3 text-sm">
              {picks.map((r) => (
                <Link key={r.id} href={`/account/academy/pick/${r.id}`} className="font-semibold underline">{r.player.firstName} · {typeof r.program === 'object' ? r.program.title : 'Next term'} →</Link>
              ))}
            </p>
          </div>
        )
      })()}
      {needNumbers.length > 0 && (
        <div className="mt-6 rounded-xl border-2 border-accent bg-accent/10 px-5 py-4" data-number-banner>
          <p className="font-semibold">Pick your shirt number</p>
          <p className="mt-1 flex flex-wrap gap-3 text-sm">{needNumbers.map((k) => <Link key={k.id} href={`/account/players/${k.id}/number`} className="font-semibold underline">Pick {k.firstName}’s number →</Link>)}</p>
        </div>
      )}

      {regPlans.map((rp) => {
        const ins = rp.instalments ?? []
        const paid = ins.filter((i) => i.status === 'paid').reduce((t, i) => t + i.amount, 0)
        const next = [...ins].sort((a, b) => a.n - b.n).find((i) => i.status !== 'paid' && i.status !== 'cancelled')
        return (
          <Link key={rp.id} href={`/plans/${rp.token}`} className={`mt-6 block rounded-xl border-2 px-5 py-4 ${rp.status === 'overdue' ? 'border-amber-500 bg-amber-500/10' : 'border-line'}`} data-reg-plan={rp.status}>
            <span className="block font-semibold">{rp.status === 'overdue' ? 'A payment plan payment didn’t go through' : 'Payment plan'} · {rp.playerName}</span>
            <span className="mt-1 block text-sm text-muted">{formatAUD(paid)} of {formatAUD(rp.total)} paid{next ? ` · next ${formatAUD(next.amount)} on ${formatDate(next.dueAt, { day: 'numeric', month: 'short' })}` : ''} — view or update card →</span>
          </Link>
        )
      })}

      {(plans.docs.length > 0 || fplusPastDue.length > 0 || invoices.length > 0) && (
        <section className="mt-10 space-y-3">
          <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Payment needed</h2>
          {fplusPastDue.map((x) => {
            const left = graceDaysLeft(x.pdr?.pastDueSince)
            return (
              <div key={`fp${x.id}`} role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-red-500/60 bg-red-500/5 p-6">
                <div>
                  <p className="font-semibold">{x.firstName}’s Foundation+ payment didn’t go through</p>
                  <p className="text-sm text-muted">
                    Please update your card so {x.firstName} keeps their {x.pdr?.tier === 'premium' ? 'Premium' : 'Standard'} plan — {left === 0 ? 'it moves to Free today' : `it moves to Free in ${left} day${left === 1 ? '' : 's'}`}. Their progress is always kept.
                  </p>
                </div>
                <a href={`/foundation-plus/billing?player=${x.id}`} className="rounded-full bg-black px-6 py-3 font-semibold text-white hover:bg-black/85">Update card →</a>
              </div>
            )
          })}
          {invoices.map((inv) => (
            <div key={`inv${inv.id}`} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-accent bg-accent/10 p-6">
              <div>
                <p className="font-semibold">Invoice {inv.reference} · {formatAUD(inv.total ?? 0)}</p>
                <p className="text-sm text-muted">{(inv.items ?? []).map((l) => l.description).join(', ')}{inv.dueDate ? ` · due ${formatDate(inv.dueDate, { day: 'numeric', month: 'short' })}` : ''}</p>
              </div>
              <a href={invoiceLink(inv)} className="rounded-full bg-black px-6 py-3 font-semibold text-white hover:bg-black/85">Pay now →</a>
            </div>
          ))}
          {plans.docs.map((b) => {
            const failed = (b.payments ?? []).filter((x) => x.status === 'failed')
            const payUrl = failed.at(-1)?.payUrl
            const owed = failed.reduce((n, x) => n + (x.amount ?? 0), 0)
            return (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-red-500/60 bg-red-500/5 p-6">
                <div>
                  <p className="font-semibold">{b.player.firstName}’s weekly {b.kind === 'group' ? 'small group' : '1-on-1s'} with {(b.coach as AcademyCoach).displayName}</p>
                  <p className="text-sm text-muted">
                    The automatic {formatAUD(owed)} payment didn’t go through · {b.sessionsPaid ?? 0} of {b.sessionsTotal} sessions paid · {b.reference}
                  </p>
                </div>
                {payUrl ? (
                  <a href={payUrl} className="rounded-full bg-black px-6 py-3 font-semibold text-white hover:bg-black/85">Pay now →</a>
                ) : (
                  <span className="text-sm text-muted">We’ll retry automatically — or call {academyBrand.phone}</span>
                )}
              </div>
            )
          })}
        </section>
      )}

      {pendingOffers.length > 0 && (
        <section className="mt-10 space-y-3">
          <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Action needed</h2>
          {pendingOffers.map((x) => {
            const prog = x.registrationOffer!.program as Program
            const team = x.team as Team | undefined
            return (
              <div key={x.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-accent p-6">
                <div>
                  <p className="font-semibold">Accept {x.firstName}’s place{team ? ` in ${team.name}` : ''}</p>
                  <p className="text-sm text-muted">{prog.title} · {formatAUD(prog.price ?? 0)}</p>
                </div>
                <Link href={`/programs/${prog.slug}/book?participant=${x.id}`} className="rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink hover:brightness-110">
                  Pay registration →
                </Link>
              </div>
            )
          })}
        </section>
      )}

      <ReflectionsCard user={user} />

      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <section>
          {teams.length > 0 && (
            <div className="mb-10">
              <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">My teams</h2>
              <TeamCards teams={teams} />
            </div>
          )}
          {termRegs.length > 0 && (
            <div className="mb-10">
              <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Training groups</h2>
              <TermList regs={termRegs} />
            </div>
          )}
          {selections.length > 0 && (
            <div className="mb-10">
              <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Trials & selections</h2>
              <SelectionList entries={selections} rules={rules} />
            </div>
          )}
          {tournaments.length > 0 && (
            <div className="mb-10" data-tournaments>
              <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Tournaments</h2>
              <ul className="mt-4 space-y-3">
                {tournaments.map((x) => (
                  <li key={x.inv.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5 ${x.inv.status === 'invited' ? 'border-2 border-accent' : 'border-line'}`} data-tournament={x.inv.status}>
                    <span>
                      <span className="block font-semibold">{x.t.name} · {x.s.name}</span>
                      <span className="text-sm text-muted">{(x.inv.playerName ?? '').split(' ')[0]} · {x.when}{x.t.venue ? ` · ${x.t.venue}` : ''}</span>
                    </span>
                    <Link href={x.url} className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white">{x.inv.status === 'invited' ? 'Accept or decline' : x.inv.status === 'accepted' ? 'Pay to confirm' : 'Confirmed — details'}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Upcoming</h2>
          {upcoming.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-line p-6 text-muted">
              Nothing booked yet. <Link href="/programs" className="font-semibold text-brand underline">Browse camps & programs</Link> or{' '}
              <Link href="/academy/trial" className="font-semibold text-brand underline">book an RFA trial</Link>
            </p>
          ) : (
            <ItemList items={upcoming} />
          )}
          {past.length > 0 && (
            <>
              <h2 className="mt-10 font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Past sessions</h2>
              <ItemList items={past} muted />
            </>
          )}
          {orders.length > 0 && (
            <section aria-labelledby="h-orders" className="mt-10">
              <h2 id="h-orders" className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">Shop orders</h2>
              <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
                {orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <div>
                      <p className="font-semibold">{(o.items ?? []).map((i) => `${i.quantity}× ${i.name}${i.size && i.size !== 'One size' ? ` (${i.size})` : ''}`).join(', ')}</p>
                      <p className="text-sm text-muted">
                        {formatDate(o.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })} · {formatAUD(o.total)}{o.discount ? ` (incl. ${formatAUD(o.discount)} off)` : ''} · {o.fulfilment === 'post' ? 'Posted to you' : 'Pick up at the club'} · {o.reference}
                      </p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${o.status === 'ready' ? 'bg-emerald-100 text-emerald-900' : o.status === 'paid' ? 'bg-amber-100 text-amber-900' : 'bg-surface-2 text-muted'}`}>
                      {orderStatus[o.status] ?? o.status}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
        <aside className="space-y-4">
          <div className="rounded-2xl border border-line bg-surface-2 p-6">
            <h2 className="font-semibold">Players</h2>
            <ul className="mt-3 space-y-3">
              {participants.docs.map((x) => (
                <li key={x.id}>
                  <Link href={`/account/players/${x.id}`} className="font-medium hover:text-brand hover:underline">{x.firstName} {x.lastName} →</Link>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {(x.memberships ?? []).map((m) => (
                      <span key={m} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${m === 'rfa' || m === 'foundation-plus' ? 'bg-black text-white' : 'bg-brand text-white'}`}>{tagLabel[m]}</span>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-muted">{inWhat.get(x.id)?.join(' · ') || 'Not in a team, group or booking right now'}</p>
                </li>
              ))}
              {participants.docs.length === 0 && <li className="text-sm text-muted">Players appear here after your first booking or offer.</li>}
            </ul>
          </div>
          {user.roles?.includes('parent') && participants.docs.length > 0 && (
            <Link href="/account/referrals" className="block rounded-2xl border-2 border-accent p-6 hover:brightness-105">
              <p className="font-semibold">Refer a Friend 🎁</p>
              <p className="mt-1 text-sm text-muted">Invite new families and earn a free kit, bag, hoodie, 1-on-1 and Academy term. Get your link →</p>
            </Link>
          )}
          {credit === 0 && (
            <Link href="/academy/1-on-1" className="block rounded-2xl bg-black p-6 text-white transition hover:bg-black/85">
              <p className="font-semibold">Book a 1-on-1</p>
              <p className="mt-1 text-sm text-white/70">Pick a time and choose a Foundation Academy coach. Book now →</p>
            </Link>
          )}
          {credit > 0 && (
            <Link href="/academy/1-on-1" className="block rounded-2xl border-2 border-accent p-6 hover:brightness-105">
              <p className="font-semibold">{credit} free 1-on-1 session{credit === 1 ? '' : 's'}</p>
              <p className="mt-1 text-sm text-muted">
                Session credit{credit === 1 ? '' : 's'}, used automatically next time you book a 1-on-1.
                {credits.nextExpiry && ` ${credits.nextExpiry.sessions === credit ? (credit === 1 ? 'Expires' : 'Expire') : `${credits.nextExpiry.sessions} expire${credits.nextExpiry.sessions === 1 ? 's' : ''}`} ${formatDate(credits.nextExpiry.at, { day: 'numeric', month: 'short', year: 'numeric' })}.`} Book now →
              </p>
            </Link>
          )}
          <Link href="/shop" className="block rounded-2xl border border-line p-6 font-semibold hover:border-brand">Shop team kit →</Link>
          <Link href="/account/messages" className="block rounded-2xl border border-line p-6 font-semibold hover:border-brand">
            Messages{familyUnread > 0 && <span className="ml-2 rounded-full bg-red-500 px-2 py-0.5 text-xs font-bold text-white">{familyUnread} new</span>} →
            <span className="mt-1 block text-sm font-normal text-muted">Message your child’s coaches and the club.</span>
          </Link>
          <Link href="/account/preferences" className="block rounded-2xl border border-line p-6 font-semibold hover:border-brand">Communication preferences →</Link>
          <Link href="/portal-guide" className="block rounded-2xl border border-line p-6 font-semibold hover:border-brand" data-help-tile>Help — how to use the portal →<span className="mt-1 block text-sm font-normal text-muted">Step-by-step guide and FAQs</span></Link>
        </aside>
      </div>
    </div>
  )
}

function ItemList({ items, muted }: { items: { key: string; date: string | null; title: string; detail: string; badge: 'RFA' | 'Club'; status?: string; href?: string }[]; muted?: boolean }) {
  return (
    <ol className={`mt-4 divide-y divide-line rounded-2xl border border-line ${muted ? 'opacity-70' : ''}`}>
      {items.map((i) => (
        <li key={i.key}>
          <Row href={i.href}>
          <p className="font-[family-name:var(--font-barlow)] text-lg font-bold uppercase text-brand">
            {i.date ? formatDate(i.date, { weekday: 'short', day: 'numeric', month: 'short' }) : 'Flexible'}
          </p>
          <div>
            <p className="font-semibold">{i.title}{i.status === 'no_show' ? ' (missed)' : ''}</p>
            <p className="text-sm text-muted">{i.detail}</p>
          </div>
          <span className="flex items-center gap-3">
            <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${i.badge === 'RFA' ? 'bg-black text-white' : 'bg-brand/10 text-brand'}`}>{i.badge}</span>
            {i.href && <span aria-hidden className="text-muted">→</span>}
          </span>
          </Row>
        </li>
      ))}
    </ol>
  )
}

function Row({ href, children }: { href?: string; children: React.ReactNode }) {
  const cls = 'grid gap-1 p-5 sm:grid-cols-[9rem_1fr_auto] sm:items-center sm:gap-6'
  return href ? <Link href={href} className={`${cls} transition hover:bg-surface-2`}>{children}</Link> : <div className={cls}>{children}</div>
}
