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
  const promo = await findDiscount(p, accountId, [{ target: round.kind === 'tournament' ? { kind: 'tournament', roundId: round.id } : { kind: 'program', programId: program.id, programType: program.type }, amount: fee }])
  const due = Math.round((fee - (promo?.off ?? 0)) * 100) / 100
  const booking = await p.create({
    collection: 'bookings',
    overrideAccess: true,
    data: {
      reference,
      referralCode: ref.code ?? entry.referralCode ?? undefined,
      program: program.id,
      status: 'pending',
      payee,
      amount: due,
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
      items: [{ name: round.kind === 'tournament' ? `${program.title} — ${squad?.name ?? 'registration'}` : program.title, description: `${entry.player.firstName} ${entry.player.lastName}`, unitAmount: fee, quantity: 1 }],
      discount: promo ? { amount: promo.off, label: promo.label } : null,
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
