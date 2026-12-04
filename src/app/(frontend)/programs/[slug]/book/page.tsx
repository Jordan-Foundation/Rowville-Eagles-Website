import Link from 'next/link'
import { PromoNotice } from '@/promotions/PromoNotice'
import { contactPrefill, familyKids } from '@/lib/family-kids'
import { ageBounds } from '@/lib/age-check'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { payload, formatAUD, formatDate } from '@/lib/payload'
import { campBookings, placesTaken } from '@/lib/payments'
import { campDayLabel, campDayList, campHoursLabel, campPrices, fullCampSaving, placesByDay, programSchedule } from '@/lib/camps'
import { localYmd } from '@/lib/time'
import { defaultPayee, programTypes } from '@/collections/Programs'
import { isPayee, paymentsMode, stripeAccounts } from '@/lib/stripe-accounts'
import { BookingForm, type CampOptions } from './BookingForm'
import { FullYearForm, type YearOptionView } from './FullYearForm'
import { loadYear, yearOptions } from '@/academy/terms/full-year'
import { redirect } from 'next/navigation'
import { currentUser } from '@/lib/auth'
import { AcademyBackdrop } from '@/components/AcademyBackdrop'
import { TermBookingForm, type TermSlotOption } from './TermBookingForm'
import { readFollowToken } from '@/lib/follow-up-token'
import { resumeValues } from '@/lib/follow-ups'
import { nightRate, programSlots, slotTaken } from '@/academy/terms/service'
import { slotLabel as termSlotLabel, spotsLeft, termQuote, yearsLabel } from '@/academy/terms/slots'
import { programPriceLabel } from '@/lib/format'
import { isPerTerm, slotCounts } from '@/academy/terms/pricing'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Book', robots: { index: false } }

const slotLabel = (iso: string) =>
  formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default async function BookPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ cancelled?: string; participant?: string; resume?: string }>
}) {
  const [{ slug }, { cancelled, participant: participantParam, resume: resumeParam }] = await Promise.all([params, searchParams])
  const p = await payload()
  // From a follow-up email ("finish booking" / "enrol after the trial"): the form opens with what they typed before
  const resumeRef = readFollowToken(resumeParam)
  const resume = resumeRef ? (await resumeValues(p, resumeRef))?.values : undefined
  const { docs } = await p.find({ pagination: false, collection: 'programs', where: { slug: { equals: slug } }, limit: 1, depth: 0 })
  const program = docs[0]
  if (!program) notFound()

  // Tournaments are by selection: register interest instead
  if (program.type === 'tournament') redirect(`/programs/${slug}/interest`)
  if (program.type === 'community') redirect(`/programs/${slug}`) // nothing to book — just come along
  // Academy terms priced by age group book through the card flow
  if (program.type === 'academy-term' && program.pricingMode === 'age-groups') redirect(`/academy/book?term=${encodeURIComponent(slug)}${cancelled ? '&cancelled=1' : ''}`)
  // …and so does the full year when its terms are (it's an option on Term 1)
  if (program.type === 'academy-year') {
    const ids = (program.yearPrograms ?? []).map((x) => (typeof x === 'object' ? x.id : x))
    const { docs: yearTerms } = ids.length ? await (await payload()).find({ pagination: false, collection: 'programs', where: { id: { in: ids } }, sort: 'startDate', limit: 4, depth: 0, overrideAccess: true }) : { docs: [] }
    if (yearTerms[0]?.pricingMode === 'age-groups') redirect(`/academy/book?term=${encodeURIComponent(yearTerms[0].slug)}${cancelled ? '&cancelled=1' : ''}`)
  }
  const academy = program.brand === 'academy'

  // Team registrations: only logged-in families with an offer for this program
  let offered: { id: number; label: string }[] = []
  if (program.type === 'registration') {
    const user = await currentUser()
    if (!user) redirect(`/login?next=${encodeURIComponent(`/programs/${slug}/book${participantParam ? `?participant=${participantParam}` : ''}`)}`)
    const { docs: kids } = await p.find({ collection: 'participants', where: { account: { equals: user.id } }, depth: 1, overrideAccess: true })
    offered = kids
      .filter((k) => k.registrationOffer?.status === 'offered' && (typeof k.registrationOffer.program === 'object' ? k.registrationOffer.program?.id : k.registrationOffer.program) === program.id)
      .map((k) => ({ id: k.id, label: `${k.firstName} ${k.lastName}${k.team && typeof k.team === 'object' ? ` — ${k.team.name}` : ''}` }))
    if (offered.length === 0) {
      return (
        <div className="container-x max-w-2xl py-20 text-center">
          <h1 className="font-display text-4xl font-bold uppercase">Registration is by invitation</h1>
          <p className="mt-4 text-muted">Team registrations open for players who receive an offer after trials. If you’ve received an offer, it will appear in your account.</p>
          <div className="mt-8 flex justify-center gap-3">
            <Link href="/account" className="rounded-full bg-brand px-6 py-3 font-semibold text-white">My account</Link>
            <Link href="/join" className="rounded-full border border-line px-6 py-3 font-semibold">Join us for trials</Link>
          </div>
        </div>
      )
    }
  }
  const payee = isPayee(program.payee) ? program.payee : defaultPayee(program.type)
  const academySettings = await p.findGlobal({ slug: 'academy-settings', depth: 0, overrideAccess: true }).catch(() => null)
  const now = new Date()
  const me = await currentUser()
  const kids = await familyKids(p, me?.id)

  // Academy terms with training times: the player's year of birth picks the slot
  let termSlots: TermSlotOption[] | null = null
  let prefill: Record<string, string> | undefined
  if (program.type === 'academy-term' || program.type === 'toddler') {
    const slots = (await programSlots(p, program.id)).filter((s) => s.active !== false)
    if (slots.length) {
      const taken = await slotTaken(p, program.id)
      // Week order: the time with the earliest first session first
      const first = (s: (typeof slots)[number]) => termQuote(s, program, nightRate(program, 1, s)).sessions[0]?.startsAt ?? 'z'
      slots.sort((a, b) => first(a).localeCompare(first(b)))
      termSlots = slots.map((s) => {
        const q = termQuote(s, program, nightRate(program, 1, s))
        const q2 = termQuote(s, program, nightRate(program, 2, s))
        return {
          id: s.id,
          label: termSlotLabel(s),
          years: program.type === 'toddler' ? 'Ages 2–5' : yearsLabel(s.birthYears),
          birthYears: (s.birthYears ?? []) as number[],
          remaining: spotsLeft(s, taken.get(s.id) ?? 0),
          sessions: q.count ? `${q.count} sessions left, from ${formatDate(q.sessions[0].startsAt, { day: 'numeric', month: 'short' })}` : 'Term finished',
          bookable: q.bookable,
          total: q.total,
          priceLabel: q.perSession !== null ? `${q.count} × ${formatAUD(q.perSession)} = ${formatAUD(q.total)}` : formatAUD(q.total),
          twoTotal: q2.total,
          twoLabel: q2.perSession !== null ? `${q2.count} × ${formatAUD(q2.perSession)} = ${formatAUD(q2.total)}` : formatAUD(q2.total),
          ...slotCounts(s, program),
        }
      })
      prefill = contactPrefill(me)
    }
  }
  const slots = await Promise.all(
    (program.slots ?? [])
      .filter((s) => new Date(s.start) > now)
      .map(async (s) => ({
        start: s.start,
        label: slotLabel(s.start) + (s.coach ? ` · ${s.coach}` : ''),
        remaining: Math.max(0, (s.capacity ?? 1) - (await placesTaken(p, program.id, s.start))),
      })),
  )
  // Holiday camps: the full camp or single days, with places per day
  const campDays = program.type === 'holiday-camp' ? campDayList(program) : []
  let camp: CampOptions | null = null
  if (campDays.length) {
    const today = localYmd(now)
    const counts = program.capacity ? placesByDay(campDays.map((d) => d.date), await campBookings(p, program.id)) : null
    const days = campDays.map((d) => ({
      date: d.date,
      label: campDayLabel(d.date),
      hours: campHoursLabel(d),
      left: d.date < today ? 0 : counts ? Math.max(0, program.capacity! - (counts.get(d.date) ?? 0)) : null,
      past: d.date < today,
    }))
    const prices = campPrices(program)
    camp = { days, fullPrice: prices.full, dayPrice: prices.day, canFull: days.every((d) => !d.past && d.left !== 0), saving: fullCampSaving(prices, days.length) }
  }
  // Academy full year: every Term 1 choice (per year of birth), priced term by term
  let yearOptionsView: YearOptionView[] | null = null
  if (program.type === 'academy-year') {
    const opts = yearOptions(await loadYear(p, program))
    yearOptionsView = opts.map((o) => ({ key: o.key, slotIds: o.slotIds.join('+'), birthYear: o.birthYear, label: o.label, terms: o.plan.terms.map((t) => ({ title: t.program.title, price: t.price, label: t.label })), sum: o.plan.sum, total: o.plan.total, saving: o.plan.saving, pct: o.plan.pct }))
  }
  let paymentsReady = program.price === 0 && !((program.type === 'academy-term' || program.type === 'toddler') && program.pricePerSession)
  try {
    paymentsReady ||= Boolean(paymentsMode(payee))
  } catch {
    /* account not connected yet */
  }
  const full =
    program.status !== 'open' ||
    (camp ? camp.days.every((d) => d.past || d.left === 0) : false) ||
    (!camp && program.capacity ? (await placesTaken(p, program.id)) >= program.capacity : false) ||
    (!termSlots && (program.slots?.length ?? 0) > 0 && slots.every((s) => s.remaining === 0))

  return (
    <div data-brand={academy ? 'academy' : undefined} data-page-brand={academy ? 'academy' : undefined} className="relative min-h-[70vh] overflow-hidden">
      {academy && <AcademyBackdrop />}
      <div className="container-x relative grid gap-12 py-14 lg:grid-cols-[1fr_24rem]">
        <div>
          <Link href={`/programs/${program.slug}`} className="text-sm text-muted hover:text-ink">← Back to program</Link>
          <p className="eyebrow mt-6">{programTypes.find((t) => t.value === program.type)?.label}</p>
          <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl">{program.type === 'registration' ? 'Register' : 'Book'}: {program.title}</h1>
          <div className="mt-6"><PromoNotice targets={[{ kind: 'program', programId: program.id, programType: program.type }]} /></div>
          {cancelled && (
            <p className="mt-6 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm">Payment was cancelled — nothing was charged. You can try again below.</p>
          )}
          <div className="mt-10">
            {!paymentsReady ? (
              <p className="panel rounded-2xl border border-line bg-surface-2 p-6">
                Online bookings for this program open soon. In the meantime, please contact the club to book.
              </p>
            ) : full ? (
              <p className="panel rounded-2xl border border-line bg-surface-2 p-6">
                This program is fully booked. Please check back later or contact the club about the waitlist.
              </p>
            ) : yearOptionsView ? (
              <FullYearForm slug={program.slug} options={yearOptionsView} payeeLabel={stripeAccounts[payee].label} prefill={{ ...contactPrefill(me), ...resume }} kids={kids} />
            ) : termSlots ? (
              <TermBookingForm slug={program.slug} slots={termSlots} perTerm={isPerTerm(program) ? program.termPrice ?? 400 : null} rates={{ one: program.pricePerSession ?? null, two: program.twoNightPricePerSession ?? null }} payeeLabel={stripeAccounts[payee].label} prefill={resume ? { ...prefill, ...resume } : prefill} kids={kids} bounds={ageBounds(program)} />
            ) : (
              <BookingForm
                slug={program.slug}
                isTeamEntry={false}
                kids={kids}
                prefill={contactPrefill(me)}
                bounds={ageBounds(program)}
                offeredPlayers={offered}
                defaultPlayer={participantParam}
                slots={slots}
                priceLabel={formatAUD(program.price ?? 0)}
                unitPrice={program.price ?? 0}
                maxChildren={program.type === 'registration' || offered?.length ? 1 : 4}
                camp={camp}
                payeeLabel={stripeAccounts[payee].label}
                resume={resume}
              />
            )}
          </div>
        </div>
        <aside className={`panel h-fit border border-line bg-surface-2 p-7 lg:sticky lg:top-24 ${academy ? 'gloss-sheen rounded-sm' : 'rounded-2xl'}`}>
          <p className="text-sm text-muted">Order summary</p>
          <p className="mt-2 text-xl font-semibold">{program.title}</p>
          <p className="mt-1 text-sm text-muted">{[program.ageRange, programSchedule(program)].filter(Boolean).join(' · ')}</p>
          {camp ? (
            <dl className="mt-6 space-y-2 border-t border-line pt-5">
              <div className="flex items-baseline justify-between"><dt className="text-muted">Full camp ({camp.days.length} days)</dt><dd className="text-2xl font-bold">{formatAUD(camp.fullPrice)}</dd></div>
              <div className="flex items-baseline justify-between"><dt className="text-muted">Single day</dt><dd className="text-lg font-semibold">{formatAUD(camp.dayPrice)}</dd></div>
              {camp.saving > 0 && <p className="text-xs text-muted">The full camp saves {formatAUD(camp.saving)} on booking every day separately. Prices are per child.</p>}
            </dl>
          ) : (
          <div className="mt-6 flex items-baseline justify-between border-t border-line pt-5">
            <span className="text-muted">{termSlots || program.type === 'registration' ? 'Total' : 'Per child'}</span>
            <span className="text-3xl font-bold">{termSlots ? programPriceLabel(program) : formatAUD(program.price ?? 0)}</span>
          </div>
          )}
          {program.priceNote && <p className="mt-3 text-xs text-muted">{program.priceNote}</p>}
        </aside>
      </div>
    </div>
  )
}
