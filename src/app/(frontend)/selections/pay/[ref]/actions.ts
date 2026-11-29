'use server'

import { redirect } from 'next/navigation'
import { checkoutReferralCode } from '@/referrals/capture'
import { newReference, startCheckout, confirmPayment, checkoutFailMessage } from '@/lib/payments'
import { paymentsMode } from '@/lib/stripe-accounts'
import { awaitingPayment } from '@/selections/payment'
import { readPrefs } from '@/selections/flow'
import { loadPayable } from './load'
import { findDiscount, recordUse } from '@/promotions/service'

export type PayState = { error?: string; values?: Record<string, string> }

const PHONE = /^(\+?61|0)[2-478]\d{8}$/

export async function payForSelection(_prev: PayState, fd: FormData): Promise<PayState> {
  const values = Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith('$')).map(([k, v]) => [k, String(v).slice(0, 2000)]))
  const fail = (error: string): PayState => ({ error, values })
  const s = (k: string) => (values[k] ?? '').trim()
  const data = await loadPayable(s('ref'), s('t'))
  if (!data) return fail('This link isn’t valid any more. Please log in to your account or contact us.')
  const { p, entry, round, program, squad, fee, payee } = data
  const ref = await checkoutReferralCode(p, fd)
  if (ref.error) return fail(ref.error)
  if (!awaitingPayment(entry)) return fail(entry.status === 'registered' ? 'This registration is already paid.' : 'This place is no longer available — please contact us.')
  if (!program || !payee) return fail('Registration isn’t set up for this round yet — please contact us.')
  if (!s('emergencyName') || !PHONE.test(s('emergencyPhone').replace(/\s+/g, ''))) return fail('Please add an emergency contact with an Australian phone number.')
  // Rowville season places: preferred training nights and game day, asked as they accept (saved even if payment isn't finished)
  const prefs = round.kind === 'rowville' ? readPrefs((k) => fd.get(k)) : null
  if (round.kind === 'rowville' && !prefs) return fail('Please choose your preferred training nights and game day (or “No preference – happy with either”).')
  if (fd.get('terms') !== 'on') return fail('Please accept the terms to continue.')
  try {
    paymentsMode(payee)
  } catch {
    return fail('Online payments aren’t set up yet — please contact us to pay.')
  }

  if (prefs) await p.update({ collection: 'selection-entries', id: entry.id, overrideAccess: true, context: { skipOffer: true }, data: { prefs: { ...prefs, answeredAt: new Date().toISOString(), remindedAt: entry.prefs?.remindedAt ?? null } } })

  const reference = newReference(payee)
  const accountId = (typeof entry.account === 'object' ? entry.account?.id : entry.account) ?? undefined
  // A scholarship covering part of the fee comes off first (directors only ever see the amount)
  const credit = round.kind === 'rowville' ? Math.min(fee, entry.scholarshipCredit ?? 0) : 0
  const base = Math.round((fee - credit) * 100) / 100
  const promo = await findDiscount(p, accountId, [{ target: round.kind === 'tournament' ? { kind: 'tournament', roundId: round.id } : { kind: 'program', programId: program.id, programType: program.type }, amount: base }])
  const due = Math.round((base - (promo?.off ?? 0)) * 100) / 100
  // Payment plan (Rowville registration): pay the first instalment now, the card is saved for the rest
  const planChoice = round.kind === 'rowville' && ['monthly', 'fortnightly'].includes(s('plan')) ? (s('plan') as 'monthly' | 'fortnightly') : null
  const { planAllowed, planSchedule } = await import('@/finance/assist/plan-rules')
  const settings = planChoice ? await (await import('@/finance/assist/plans')).planSettings(p) : null
  if (planChoice && !planAllowed(due, planChoice, settings!)) return fail('A payment plan isn’t available for this amount — please pay in full, or contact us.')
  const schedule = planChoice ? planSchedule(due, planChoice, new Date(), settings!) : null
  const booking = await p.create({
    collection: 'bookings',
    overrideAccess: true,
    data: {
      reference,
      referralCode: ref.code ?? entry.referralCode ?? undefined,
      program: program.id,
      status: 'pending',
      payee,
      amount: schedule ? schedule[0].amount : due,
      ...(schedule ? { planFrequency: planChoice!, planTotal: due } : {}),
      ...(credit > 0 ? { scholarshipApplied: true } : {}),
      discount: promo?.off,
      promotion: promo?.promotion,
      bookingType: 'enrolment',
      birthYear: entry.playingBirthYear ?? entry.birthYear,
      account: typeof entry.account === 'object' ? entry.account?.id : entry.account,
      participant: typeof entry.participant === 'object' ? entry.participant?.id : entry.participant,
      selectionEntry: entry.id,
      contact: entry.contact,
      player: {
        firstName: entry.player.firstName,
        lastName: entry.player.lastName,
        dateOfBirth: entry.player.dateOfBirth,
        teamName: squad?.name,
        medical: s('medical') || undefined,
        emergencyName: s('emergencyName'),
        emergencyPhone: s('emergencyPhone').replace(/\s+/g, ''),
        photoConsent: fd.get('photoConsent') === 'on',
      },
    },
  })
  if (promo && accountId) await recordUse(p, { applied: promo, account: accountId, kind: round.kind === 'tournament' ? 'tournament' : 'program', reference, paidAmount: due })
  if (due <= 0) {
    await confirmPayment(p, 'booking', reference)
    redirect(`/checkout/success?kind=booking&ref=${reference}`)
  }
  let url: string
  try {
    const checkout = await startCheckout({
      payee,
      kind: 'booking',
      reference,
      email: entry.contact.email,
      items: schedule
        ? [{ name: `${program.title} — payment 1 of ${schedule.length}`, description: `${entry.player.firstName} ${entry.player.lastName} · payment plan`, unitAmount: schedule[0].amount, quantity: 1 }]
        : [{ name: round.kind === 'tournament' ? `${program.title} — ${squad?.name ?? 'registration'}` : program.title, description: `${entry.player.firstName} ${entry.player.lastName}`, unitAmount: base, quantity: 1 }],
      discount: !schedule && promo ? { amount: promo.off, label: promo.label } : null,
      ...(schedule ? { saveCardFor: { note: `Your card will be saved for the remaining ${schedule.length - 1} payments of your plan. No extra fees.` } } : {}),
      cancelPath: `/selections/pay/${entry.reference}${s('t') ? `?t=${s('t')}` : ''}`,
    })
    if (checkout.sessionId) await p.update({ collection: 'bookings', id: booking.id, data: { stripeCheckoutId: checkout.sessionId }, overrideAccess: true })
    url = checkout.url
  } catch (e) {
    p.logger.error(e)
    await p.update({ collection: 'bookings', id: booking.id, data: { status: 'cancelled' }, overrideAccess: true })
    return fail(checkoutFailMessage(e, 'We couldn’t start the payment. Please try again shortly.'))
  }
  redirect(url)
}

export type AssistState = { ok?: boolean; error?: string }

/** "Apply for a scholarship" from the registration page (the family's private link or their login). */
export async function applyScholarshipAction(_prev: AssistState, fd: FormData): Promise<AssistState> {
  const s = (k: string, max = 2000) => String(fd.get(k) ?? '').trim().slice(0, max)
  const data = await loadPayable(s('ref'), s('t'))
  if (!data) return { error: 'This link isn’t valid any more. Please log in to your account or contact us.' }
  if (data.round.kind !== 'rowville') return { error: 'Scholarships are for Rowville Eagles registration.' }
  if (fd.get('understand') !== 'on') return { error: 'Please tick the box to confirm you understand how applications are reviewed.' }
  const level = s('supportLevel')
  if (!['full', 'part', 'unsure'].includes(level)) return { error: 'Please choose what level of support would help.' }
  if (!s('parentName') || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s('email'))) return { error: 'Please add your name and email so we can get back to you.' }
  try {
    const { applyForScholarship } = await import('@/finance/assist/scholarships')
    await applyForScholarship(data.p, data.entry, { parentName: s('parentName', 120), email: s('email', 200), mobile: s('mobile', 40), players: s('players', 200), supportLevel: level as 'full' | 'part' | 'unsure', situation: s('situation', 3000), wantsPlan: (['yes', 'no'].includes(s('wantsPlan')) ? s('wantsPlan') : null) as 'yes' | 'no' | null, other: s('other') })
  } catch (e) {
    const { ScholarshipError } = await import('@/finance/assist/scholarships')
    return { error: e instanceof ScholarshipError ? e.message : 'Something went wrong — please try again.' }
  }
  return { ok: true }
}
