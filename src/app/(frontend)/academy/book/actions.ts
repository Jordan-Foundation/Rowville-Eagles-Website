'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { payload } from '@/lib/payload'
import { rateLimit, normaliseEmail, validEmail } from '@/lib/form-guard'
import { birthYearOf } from '@/lib/age-groups'
import { rememberKid } from '@/lib/family-kids'
import { checkoutFailMessage, confirmPayment, startCheckout } from '@/lib/payments'
import { checkoutReferralCode } from '@/referrals/capture'
import { ensureAccount, findOrCreateParticipant } from '@/lib/accounts'
import { createTermBooking, emailInterest, existingRegistration, programSlots, slotTaken, TermClosedError } from '@/academy/terms/service'
import { optionForYear, termOptions, validChoice } from '@/academy/terms/booking-options'
import { bookableTerms } from '@/academy/terms/book-flow'
import { createYearBooking, fullYearFor } from '@/academy/terms/year-flow'

export type FlowChild = {
  participantId?: number | null
  firstName: string
  lastName: string
  dob: string
  birthYear: number
  slotIds: number[]
  medical?: string
  emergencyName: string
  emergencyPhone: string
  photoConsent?: boolean
  /** Full year: these are the Term 1 days (2 a week); Terms 2–4 are picked before each term */
  fullYear?: boolean
}
export type FlowInput = {
  program: number
  children: FlowChild[]
  contact?: { firstName: string; lastName: string; email: string; phone: string }
  terms: boolean
  referralCode?: string
  /** Join the waitlist for the chosen day(s) instead of paying */
  waitlist?: boolean
}
export type FlowResult = { error: string; code?: 'login' | 'year' | 'full'; child?: number } | { waitlisted: { reference: string; email: string; name: string }[] }

const s = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n)

/**
 * Pay for one or more children's term places in one checkout (one booking each, sharing the lead booking's
 * reference), or join the waitlist. Everything is checked again here: the age group comes from the year of
 * birth, the days from the term's setup, the price from the server.
 */
export async function bookFlow(input: FlowInput): Promise<FlowResult> {
  const p = await payload()
  const limited = await rateLimit(p, 'academy-flow', { perIp: 20 })
  if (limited) return { error: limited }
  if (!input?.terms) return { error: 'Please accept the terms to continue.' }
  const children = (input.children ?? []).slice(0, 6)
  if (!children.length) return { error: 'Add a child to book.' }

  const program = (await bookableTerms(p)).find((t) => t.id === Number(input.program))
  if (!program) return { error: 'Bookings for this term have closed.' }
  const [slots, taken] = await Promise.all([programSlots(p, program.id), slotTaken(p, program.id)])
  const options = termOptions(program, slots, taken)
  const year = children.some((c) => c.fullYear) && !input.waitlist ? await fullYearFor(p, program) : null
  if (children.some((c) => c.fullYear) && !input.waitlist && !year) return { error: 'The full year isn’t available right now — please choose a term instead.' }

  // Who's booking: the signed-in parent, or a new family account (made before paying)
  const { user } = await p.auth({ headers: await headers() })
  const me = user?.collection === 'users' ? user : null
  let contact: { firstName: string; lastName: string; email: string; phone: string }
  let accountId: number
  if (me) {
    contact = { firstName: s(input.contact?.firstName) || me.firstName || '', lastName: s(input.contact?.lastName) || me.lastName || '', email: me.email, phone: s(input.contact?.phone, 40) || me.phone || '' }
    accountId = me.id
  } else {
    contact = { firstName: s(input.contact?.firstName), lastName: s(input.contact?.lastName), email: normaliseEmail(s(input.contact?.email)), phone: s(input.contact?.phone, 40) }
    if (!contact.firstName || !contact.lastName || !contact.phone) return { error: 'Please complete your details.' }
    if (!validEmail(contact.email)) return { error: 'Please enter a valid email address.' }
    const exists = await p.count({ collection: 'users', where: { email: { equals: contact.email } }, overrideAccess: true })
    if (exists.totalDocs) return { error: 'You already have an account with this email — log in to continue (your choices are kept).', code: 'login' }
    accountId = 0
  }
  if (!contact.phone) return { error: 'Please add a mobile number.' }

  // Check every child before anything is created
  const checked = []
  for (const [i, c] of children.entries()) {
    const first = s(c.firstName, 60)
    const last = s(c.lastName, 60)
    const dob = s(c.dob, 10)
    if (!first || !last || !dob || Number.isNaN(Date.parse(dob))) return { error: 'Please complete each child’s name and date of birth.', child: i }
    // Players are placed by year of birth: the date of birth must match the year they picked
    if (birthYearOf(dob) !== Number(c.birthYear)) return { error: `${first}’s date of birth is in ${birthYearOf(dob)}, not ${c.birthYear} — please choose again for ${birthYearOf(dob)}.`, code: 'year', child: i }
    const group = optionForYear(options, Number(c.birthYear))
    if (!group) return { error: `We don’t have an academy group for players born in ${c.birthYear} this term.`, child: i }
    if (input.waitlist) {
      checked.push({ c, first, last, dob, group, slots: [] as typeof group.days[number]['slots'] })
      continue
    }
    const v = validChoice(group, (c.slotIds ?? []).map(Number))
    if (!v.ok) return { error: v.reason, code: v.reason.includes('filled') ? 'full' : undefined, child: i }
    if (c.fullYear && (v.slots.length !== 2 || !group.twoAWeek)) return { error: `The full year is 2 sessions a week in Term 1 — please choose a pair of days for ${first}.`, child: i }
    if (!s(c.emergencyName) || !s(c.emergencyPhone, 40)) return { error: `Please add an emergency contact for ${first}.`, child: i }
    // Two children on the last place of a day
    const need = new Map<number, number>()
    for (const x of checked) for (const sl of x.slots) need.set(sl.id, (need.get(sl.id) ?? 0) + 1)
    for (const sl of v.slots) if (sl.remaining !== null && (need.get(sl.id) ?? 0) + 1 > sl.remaining) return { error: `Sorry, ${sl.weekday} only has ${sl.remaining} place${sl.remaining === 1 ? '' : 's'} left.`, code: 'full', child: i }
    const ex = await existingRegistration(p, program.id, { firstName: first, lastName: last, dateOfBirth: dob })
    if (ex && (ex.status === 'paid' || ex.status === 'offered')) return { error: ex.status === 'paid' ? `${first} is already booked for ${program.title}.` : `We’ve already offered ${first} a place — use the link in your email to confirm and pay.`, child: i }
    if (c.fullYear && year) {
      for (const t of year.terms.slice(1)) {
        const later = await existingRegistration(p, t.id, { firstName: first, lastName: last, dateOfBirth: dob })
        if (later && (later.status === 'paid' || later.status === 'offered')) return { error: `${first} is already booked for ${t.title} — book ${program.title} on its own instead.`, child: i }
      }
    }
    checked.push({ c, first, last, dob, group, slots: v.slots })
  }

  if (!accountId) accountId = (await ensureAccount(p, contact)).user.id
  const referral = await checkoutReferralCode(p, (() => { const fd = new FormData(); if (input.referralCode) fd.set('referralCode', s(input.referralCode, 40)); return fd })())
  if (referral.error) return { error: referral.error }

  // Each child on the account (with their medical and emergency details for next time)
  const people = []
  for (const x of checked) {
    const participantId =
      (await rememberKid(p, accountId, { participantId: me ? (x.c.participantId ?? null) : null, firstName: x.first, lastName: x.last, dateOfBirth: x.dob, medical: s(x.c.medical, 2000) || undefined, emergencyName: s(x.c.emergencyName), emergencyPhone: s(x.c.emergencyPhone, 40), photoConsent: !!x.c.photoConsent })) ??
      (await findOrCreateParticipant(p, accountId, { firstName: x.first, lastName: x.last, dateOfBirth: x.dob })).id
    people.push({ ...x, participantId, player: { firstName: x.first, lastName: x.last, dateOfBirth: x.dob, medical: s(x.c.medical, 2000) || undefined, emergencyName: s(x.c.emergencyName), emergencyPhone: s(x.c.emergencyPhone, 40), photoConsent: !!x.c.photoConsent } })
  }

  // Waitlist: nothing charged — we email when a place comes up
  if (input.waitlist) {
    const out = []
    for (const x of people) {
      const days = (x.c.slotIds ?? []).map((id) => x.group.days.flatMap((d) => d.slots).find((sl) => sl.id === Number(id))?.weekday).filter(Boolean)
      const reg = await p.create({ collection: 'academy-registrations', overrideAccess: true, data: { program: program.id, status: 'interest', contact, player: x.player, account: accountId, participant: x.participantId ?? undefined, ageGroup: x.group.label, notes: `Waitlist${days.length ? `: ${days.join(' & ')}` : ''}` } })
      await emailInterest(p, reg, program, 'full').catch((e) => p.logger.error({ err: e, msg: 'Waitlist email failed' }))
      out.push({ reference: reg.reference ?? '', email: contact.email, name: x.first })
    }
    return { waitlisted: out }
  }

  // One registration per training time, one booking per child, one checkout for everyone
  type Made = { booking: { id: number }; reference: string; payee: Awaited<ReturnType<typeof createTermBooking>>['payee']; amount: number; promo: { off: number; label: string } | null; lineItems: Awaited<ReturnType<typeof createTermBooking>>['lineItems'] }
  const made: Made[] = []
  let lead: string | undefined
  try {
    for (const x of people) {
      const ex = await existingRegistration(p, program.id, x.player)
      if (ex?.status === 'pending_payment') {
        for (const id of [ex.id, typeof ex.pairedWith === 'object' ? ex.pairedWith?.id : ex.pairedWith].filter(Boolean) as number[]) await p.update({ collection: 'academy-registrations', id, overrideAccess: true, data: { status: 'cancelled', notes: 'Replaced by a new booking' } })
      }
      if (x.c.fullYear && year) {
        const y = await createYearBooking(p, { year: year.year, terms: year.terms, t1Group: x.group, t1Slots: x.slots, birthYear: Number(x.c.birthYear), contact, player: x.player, accountId, participantId: x.participantId ?? null, checkoutGroup: lead ?? null, referralCode: referral.code })
        if (!lead) {
          lead = y.reference
          if (people.length > 1) await p.update({ collection: 'bookings', id: y.booking.id, overrideAccess: true, data: { checkoutGroup: lead } })
        }
        made.push(y)
        continue
      }
      const full = slots.filter((sl) => x.slots.some((o) => o.id === sl.id)).sort((a, b) => x.slots.findIndex((o) => o.id === a.id) - x.slots.findIndex((o) => o.id === b.id))
      const regs = []
      for (const sl of full) regs.push(await p.create({ collection: 'academy-registrations', overrideAccess: true, showHiddenFields: true, data: { program: program.id, status: 'pending_payment', slot: sl.id, contact, player: x.player, account: accountId, participant: x.participantId ?? undefined, nights: full.length === 2 ? '2' : '1' } }))
      const t = await createTermBooking(p, regs.map((reg, i) => ({ reg, slot: full[i] })), program, { referralCode: referral.code, checkoutGroup: lead ?? null })
      if (!lead) {
        lead = t.reference
        if (people.length > 1) await p.update({ collection: 'bookings', id: t.booking.id, overrideAccess: true, data: { checkoutGroup: lead } })
      }
      made.push(t)
    }
  } catch (e) {
    for (const t of made) await p.update({ collection: 'bookings', id: t.booking.id, overrideAccess: true, data: { status: 'cancelled' } })
    if (e instanceof TermClosedError) return { error: e.message }
    throw e
  }
  const reference = lead!
  const due = Math.round(made.reduce((n, t) => n + t.amount, 0) * 100) / 100
  let url: string
  if (!due) {
    await confirmPayment(p, 'booking', reference)
    url = `/checkout/success?kind=booking&ref=${reference}`
  } else {
    const off = Math.round(made.reduce((n, t) => n + (t.promo?.off ?? 0), 0) * 100) / 100
    try {
      const checkout = await startCheckout({
        payee: made[0].payee,
        kind: 'booking',
        reference,
        email: contact.email,
        items: made.flatMap((t) => t.lineItems),
        discount: off > 0 ? { amount: off, label: made.filter((t) => t.promo).length > 1 ? 'Discounts' : made.find((t) => t.promo)!.promo!.label } : null,
        cancelPath: `/academy/book?cancelled=1`,
      })
      if (checkout.sessionId) for (const t of made) await p.update({ collection: 'bookings', id: t.booking.id, overrideAccess: true, data: { stripeCheckoutId: checkout.sessionId } })
      url = checkout.url
    } catch (e) {
      for (const t of made) await p.update({ collection: 'bookings', id: t.booking.id, overrideAccess: true, data: { status: 'cancelled' } })
      p.logger.error(e)
      return { error: checkoutFailMessage(e, 'We couldn’t start the payment. Please try again, or contact us if this keeps happening.') }
    }
  }
  redirect(url)
}

export type NotifyState = { done?: boolean; error?: string }

/** "Notify me" while bookings are closed: one email when they open. */
export async function notifyMe(_prev: NotifyState, fd: FormData): Promise<NotifyState> {
  const email = normaliseEmail(String(fd.get('email') ?? ''))
  if (String(fd.get('website') ?? '')) return { done: true } // honeypot
  if (!validEmail(email)) return { error: 'Please enter a valid email address.' }
  const p = await payload()
  const limited = await rateLimit(p, 'academy-notify', { email, perIp: 10, perEmail: 3 })
  if (limited) return { error: limited }
  const program = Number(fd.get('program')) || undefined
  const { totalDocs } = await p.count({ collection: 'academy-notify', where: { email: { equals: email }, notifiedAt: { exists: false } }, overrideAccess: true })
  if (!totalDocs) await p.create({ collection: 'academy-notify', overrideAccess: true, data: { email, program } })
  return { done: true }
}
