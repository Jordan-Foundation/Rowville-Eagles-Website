import { randomBytes } from 'crypto'
import type { Payload } from 'payload'
import type { Booking, PaymentPlan, SelectionEntry, User } from '@/payload-types'
import { sendEmail } from '../../lib/email'
import { emailLayout, esc } from '../../lib/email-templates'
import { formatAUD, formatDate } from '../../lib/format'
import { siteUrl } from '../../lib/payments'
import { paymentsMode, stripeFor } from '../../lib/stripe-accounts'
import { afterFailure, chargeDue, PLAN_DEFAULTS, planSchedule, planStatus, planTotals, shiftUnpaid, type Frequency, type PlanSettings } from './plan-rules'

/**
 * Payment plans for Rowville Eagles registration (server). The first payment goes through Stripe Checkout with the
 * card saved for later; this file creates the plan afterwards and the hourly job charges the rest to the saved card
 * (off-session). Failures are retried twice, 2 days apart; then the instalment is overdue and Management is told.
 * In local test mode (no Stripe keys) charges succeed unless `testFailNext` is set on the plan.
 */

const q = { overrideAccess: true } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
export class PlanError extends Error {}
type Inst = NonNullable<PaymentPlan['instalments']>[number]

export async function planSettings(p: Payload): Promise<PlanSettings & { reviewTimeframe: string }> {
  const s = await p.findGlobal({ slug: 'finance-settings', depth: 0, ...q }).catch(() => null)
  const a = (s as { assistance?: Partial<PlanSettings> & { reviewTimeframe?: string | null } } | null)?.assistance ?? {}
  return { monthlyCount: a.monthlyCount || PLAN_DEFAULTS.monthlyCount, fortnightlyCount: a.fortnightlyCount || PLAN_DEFAULTS.fortnightlyCount, planMonths: a.planMonths || PLAN_DEFAULTS.planMonths, reviewTimeframe: a.reviewTimeframe || 'within a few days' }
}

export const planUrl = (plan: Pick<PaymentPlan, 'token'>) => `${siteUrl()}/plans/${plan.token}`
const day = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

function scheduleRows(instalments: Inst[]): [string, string][] {
  return instalments.map((i) => [`Payment ${i.n} · ${day(i.dueAt)}`, `${formatAUD(i.amount)}${i.status === 'paid' ? ' — paid' : ''}`])
}

/** After the first payment: create the plan (schedule, saved card) and email the family their schedule. */
export async function createPlanFromBooking(p: Payload, booking: Booking) {
  if (!booking.planFrequency || booking.paymentPlan) return null
  const entryId = rel(booking.selectionEntry)
  if (!entryId) return null
  const s = await planSettings(p)
  const total = booking.planTotal ?? booking.amount ?? 0
  const schedule = planSchedule(total, booking.planFrequency as Frequency, new Date(booking.createdAt), s)
  // The card saved at checkout (test mode: a pretend card)
  let customer = 'cus_test'
  let paymentMethod = 'pm_test'
  if (paymentsMode('club') === 'stripe' && booking.stripeCheckoutId) {
    const session = await stripeFor('club').checkout.sessions.retrieve(booking.stripeCheckoutId, { expand: ['payment_intent'] })
    customer = typeof session.customer === 'string' ? session.customer : (session.customer?.id ?? '')
    const pi = session.payment_intent && typeof session.payment_intent === 'object' ? session.payment_intent : null
    paymentMethod = pi ? (typeof pi.payment_method === 'string' ? pi.payment_method : (pi.payment_method?.id ?? '')) : ''
  }
  const entry = (await p.findByID({ collection: 'selection-entries', id: entryId, depth: 1, ...q })) as SelectionEntry
  const now = new Date().toISOString()
  const plan = await p.create({
    collection: 'payment-plans',
    ...q,
    data: {
      entry: entryId,
      booking: booking.id,
      account: rel(booking.account) ?? rel(entry.account) ?? undefined,
      playerName: `${entry.player.firstName} ${entry.player.lastName}`,
      contactEmail: booking.contact.email,
      program: typeof booking.program === 'object' ? booking.program.title : undefined,
      total,
      frequency: booking.planFrequency as Frequency,
      status: 'active',
      instalments: schedule.map((i) => (i.n === 1 ? { n: 1, dueAt: i.dueAt, amount: booking.amount ?? i.amount, status: 'paid' as const, paidAt: now, paidVia: 'checkout' as const, attempts: 1 } : { n: i.n, dueAt: i.dueAt, amount: i.amount, status: 'scheduled' as const, attempts: 0 })),
      stripeCustomerId: customer,
      stripePaymentMethodId: paymentMethod,
      token: randomBytes(18).toString('base64url'),
    },
  })
  await p.update({ collection: 'bookings', id: booking.id, ...q, data: { paymentPlan: plan.id } })
  const html = emailLayout('club', [
    {
      heading: 'Your payment plan is set up',
      intro: `Hi ${esc(booking.contact.firstName)} — thanks! ${esc(entry.player.firstName)}’s registration is confirmed. Here’s your payment plan: we’ll charge the card you used automatically on each date. There are no extra fees.`,
      rows: [...scheduleRows(plan.instalments ?? []), ['Total', formatAUD(total)]],
      cta: { label: 'View your plan', href: planUrl(plan) },
      after: 'You can update your card or pay the rest early at any time from that link.',
    },
  ])
  await sendEmail(p, { to: booking.contact.email, subject: `Your payment plan for ${entry.player.firstName}’s registration`, html, sender: 'club', userId: rel(booking.account) ?? undefined })
  return plan
}

type ChargeResult = { ok: true; id: string } | { ok: false; code: string; message: string; id?: string }

/** Charge an amount to the plan's saved card (off-session). */
async function chargeCard(p: Payload, plan: PaymentPlan, amount: number, label: string, key: string): Promise<ChargeResult> {
  if (paymentsMode('club') !== 'stripe') {
    if ((plan.testFailNext ?? 0) > 0) {
      await p.update({ collection: 'payment-plans', id: plan.id, ...q, data: { testFailNext: (plan.testFailNext ?? 1) - 1 } })
      plan.testFailNext = (plan.testFailNext ?? 1) - 1
      return { ok: false, code: plan.testFailCode || 'card_declined', message: 'Your card was declined (test).' }
    }
    return { ok: true, id: `pi_test_${key}` }
  }
  try {
    const pi = await stripeFor('club').paymentIntents.create(
      {
        amount: Math.round(amount * 100),
        currency: 'aud',
        customer: plan.stripeCustomerId!,
        payment_method: plan.stripePaymentMethodId!,
        off_session: true,
        confirm: true,
        description: `${plan.playerName} — ${label}`,
        metadata: { kind: 'plan', plan: String(plan.id) },
      },
      { idempotencyKey: `plan-${plan.id}-${key}` },
    )
    return pi.status === 'succeeded' ? { ok: true, id: pi.id } : { ok: false, code: pi.status, message: `Payment ${pi.status}`, id: pi.id }
  } catch (e) {
    const err = e as { code?: string; decline_code?: string; message?: string; raw?: { payment_intent?: { id?: string } } }
    return { ok: false, code: err.code || err.decline_code || 'failed', message: (err.message || 'Card payment failed').slice(0, 200), id: err.raw?.payment_intent?.id }
  }
}

/** Save the plan with its status worked out, keep the "NP" flag in step, and finish up when fully paid. */
async function savePlan(p: Payload, plan: PaymentPlan, instalments: Inst[], extra: Partial<PaymentPlan> = {}) {
  const status = planStatus(instalments as never, (extra.status ?? plan.status) as never)
  const done = status === 'completed' && plan.status !== 'completed'
  const saved = await p.update({ collection: 'payment-plans', id: plan.id, ...q, data: { ...extra, instalments, status, ...(done ? { completedAt: new Date().toISOString() } : {}) } })
  // "NP" on the selection boards: shown while an instalment is overdue (or the plan was cancelled with money owing)
  const owing = status === 'overdue' || (status === 'cancelled' && planTotals(instalments).remaining > 0)
  await p.update({ collection: 'selection-entries', id: rel(plan.entry)!, ...q, context: { skipOffer: true }, data: { planOverdue: owing } })
  // Refer a Friend: counts once the registration is fully paid
  if (done && plan.booking) await (await import('../../referrals/service')).recordBookingReferral(p, rel(plan.booking)!, { amount: plan.total }).catch((err) => p.logger.error({ err, msg: `Referral for plan ${plan.id}` }))
  return saved
}

async function familyEmail(p: Payload, plan: PaymentPlan, subject: string, heading: string, intro: string) {
  if (!plan.contactEmail) return
  const html = emailLayout('club', [{ heading, intro, cta: { label: 'Update card', href: planUrl(plan) }, after: 'If you have any questions or need a hand, just reply to this email — we’re happy to help.' }])
  await sendEmail(p, { to: plan.contactEmail, subject, html, sender: 'club', userId: rel(plan.account) ?? undefined })
}

/** Try one instalment. Returns what happened. */
export async function chargeInstalment(p: Payload, plan: PaymentPlan, n: number, now = new Date()) {
  const instalments = [...(plan.instalments ?? [])]
  const idx = instalments.findIndex((i) => i.n === n)
  const inst = instalments[idx]
  if (!inst || inst.status === 'paid' || inst.status === 'cancelled') return 'skipped'
  const r = await chargeCard(p, plan, inst.amount, `payment ${inst.n} of ${instalments.length}`, `${inst.n}-${(inst.attempts ?? 0) + 1}`)
  if (r.ok) {
    instalments[idx] = { ...inst, status: 'paid', paidAt: now.toISOString(), paidVia: 'card', paymentIntentId: r.id, attempts: (inst.attempts ?? 0) + 1, nextAttemptAt: null, lastError: null }
    await savePlan(p, plan, instalments)
    return 'paid'
  }
  const f = afterFailure(inst.attempts ?? 0, now)
  instalments[idx] = { ...inst, ...f, lastError: `${r.code}: ${r.message}`.slice(0, 200), paymentIntentId: r.id ?? inst.paymentIntentId }
  const saved = await savePlan(p, plan, instalments)
  const player = esc((plan.playerName ?? '').split(' ')[0] || 'your player')
  const auth = r.code === 'authentication_required'
  if (f.status === 'failed') {
    await familyEmail(p, saved, auth ? 'Please confirm your registration payment' : 'We couldn’t take a registration payment', auth ? 'Your bank needs you to confirm a payment' : 'A payment didn’t go through', auth
      ? `Hi — your bank has asked you to confirm ${formatAUD(inst.amount)} for ${player}’s registration (payment ${inst.n} of ${instalments.length}). It only takes a moment: tap below, then follow your bank’s steps.`
      : `Hi — we tried to take ${formatAUD(inst.amount)} for ${player}’s registration (payment ${inst.n} of ${instalments.length}) but it didn’t go through. No stress — we’ll try again in 2 days. If your card has changed, you can update it below.`)
    await p.update({ collection: 'payment-plans', id: plan.id, ...q, data: { failedEmailAt: now.toISOString() } })
  } else {
    await familyEmail(p, saved, 'Your registration payment is overdue', 'A payment is overdue', `Hi — we weren’t able to take ${formatAUD(inst.amount)} for ${player}’s registration after a few tries. Please update your card below and we’ll take the payment straight away — or reply to this email if you need a hand.`)
    if (!saved.overdueNotifiedAt) {
      const { record } = await import('../../staff-feed/service')
      await record(p, `payment-plan:${plan.id}:overdue:${inst.n}`, { kind: 'problem', title: `Payment plan overdue: ${plan.playerName}`, detail: `Payment ${inst.n} of ${instalments.length} · ${formatAUD(inst.amount)} — failed 3 times`, href: `/management/finance/plans/${plan.id}` })
      await p.update({ collection: 'payment-plans', id: plan.id, ...q, data: { overdueNotifiedAt: now.toISOString() } })
    }
  }
  return f.status
}

/** Hourly: charge every instalment that's due (and retries whose time has come). */
export async function runPaymentPlans(p: Payload, now = new Date()) {
  const { docs } = await p.find({ collection: 'payment-plans', where: { status: { in: ['active', 'overdue'] } }, limit: 1000, depth: 0, ...q, pagination: false })
  const out = { paid: 0, failed: 0, overdue: 0 }
  for (const plan0 of docs as PaymentPlan[]) {
    let plan = plan0
    for (const inst of [...(plan0.instalments ?? [])].sort((a, b) => a.n - b.n)) {
      if (inst.status === 'overdue') break // wait for a new card (or Management) before charging later payments
      if (!chargeDue(inst as never, now)) continue
      const r = await chargeInstalment(p, plan, inst.n, now).catch((err) => {
        p.logger.error({ err, msg: `Plan ${plan.id} payment ${inst.n}` })
        return 'error'
      })
      if (r === 'paid') out.paid++
      else if (r === 'failed') out.failed++
      else if (r === 'overdue') out.overdue++
      plan = (await p.findByID({ collection: 'payment-plans', id: plan.id, depth: 0, ...q })) as PaymentPlan
      if (r !== 'paid') break // one problem at a time: don't charge later ones after a failure
    }
  }
  return out
}

// ── Family: view, update card, pay off early ────────────────────────────────

export async function planByToken(p: Payload, token: string) {
  if (!/^[\w-]{20,40}$/.test(token)) return null
  const { docs } = await p.find({ collection: 'payment-plans', where: { token: { equals: token } }, limit: 1, depth: 0, showHiddenFields: true, ...q, pagination: false })
  return (docs[0] as PaymentPlan | undefined) ?? null
}

/** Charge anything failed or overdue straight away (after a new card). */
async function retryOutstanding(p: Payload, plan: PaymentPlan, now = new Date()) {
  let cur = plan
  for (const inst of [...(plan.instalments ?? [])].sort((a, b) => a.n - b.n)) {
    if (inst.status !== 'failed' && inst.status !== 'overdue') continue
    const r = await chargeInstalment(p, cur, inst.n, now)
    cur = (await p.findByID({ collection: 'payment-plans', id: plan.id, depth: 0, ...q })) as PaymentPlan
    if (r !== 'paid') return r
  }
  return 'ok'
}

/** Start updating the card: Stripe's secure card page (test mode: straight back as updated). */
export async function startCardUpdate(p: Payload, plan: PaymentPlan) {
  const back = planUrl(plan)
  if (paymentsMode('club') !== 'stripe') return `${back}?card=test`
  const session = await stripeFor('club').checkout.sessions.create({
    mode: 'setup',
    customer: plan.stripeCustomerId!,
    currency: 'aud',
    metadata: { kind: 'plan-card', plan: String(plan.id) },
    success_url: `${back}?card=done&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  })
  return session.url!
}

/** Back from the card page: use the new card from now on, and take anything outstanding. */
export async function finishCardUpdate(p: Payload, plan: PaymentPlan, sessionId: string | null) {
  let pm = 'pm_test_new'
  if (paymentsMode('club') === 'stripe') {
    if (!sessionId) throw new PlanError('That card update didn’t finish — please try again.')
    const session = await stripeFor('club').checkout.sessions.retrieve(sessionId, { expand: ['setup_intent'] })
    if (session.metadata?.plan !== String(plan.id)) throw new PlanError('That card update doesn’t belong to this plan.')
    const si = session.setup_intent && typeof session.setup_intent === 'object' ? session.setup_intent : null
    pm = si ? (typeof si.payment_method === 'string' ? si.payment_method : (si.payment_method?.id ?? '')) : ''
    if (!pm) throw new PlanError('That card update didn’t finish — please try again.')
  }
  const updated = (await p.update({ collection: 'payment-plans', id: plan.id, ...q, data: { stripePaymentMethodId: pm, testFailNext: 0 } })) as PaymentPlan
  return retryOutstanding(p, updated)
}

/** Pay everything left now, with the saved card. */
export async function payOffRemaining(p: Payload, plan: PaymentPlan, now = new Date()) {
  const left = (plan.instalments ?? []).filter((i) => i.status !== 'paid' && i.status !== 'cancelled')
  const amount = planTotals(left.map((i) => ({ status: 'unpaid', amount: i.amount }))).total
  if (!left.length || amount <= 0) throw new PlanError('There’s nothing left to pay — thank you!')
  const r = await chargeCard(p, plan, amount, 'remaining balance', `payoff-${left.map((i) => i.n).join('-')}`)
  if (!r.ok) throw new PlanError('Your card didn’t go through. Please update your card and try again.')
  const instalments = (plan.instalments ?? []).map((i) => (i.status === 'paid' || i.status === 'cancelled' ? i : { ...i, status: 'paid' as const, paidAt: now.toISOString(), paidVia: 'payoff' as const, paymentIntentId: r.id, nextAttemptAt: null }))
  await savePlan(p, plan, instalments, { status: plan.status === 'paused' ? 'active' : plan.status })
  return amount
}

// ── Management ───────────────────────────────────────────────────────────────

export async function managePlan(p: Payload, id: number, op: 'pause' | 'resume' | 'cancel' | 'shift' | 'mark-paid', o: { days?: number; n?: number; by: User }) {
  const plan = (await p.findByID({ collection: 'payment-plans', id, depth: 0, ...q })) as PaymentPlan
  const instalments = [...(plan.instalments ?? [])]
  if (op === 'pause') {
    if (plan.status === 'completed' || plan.status === 'cancelled') throw new PlanError('This plan has finished.')
    return savePlan(p, plan, instalments, { status: 'paused' })
  }
  if (op === 'resume') return savePlan(p, plan, instalments, { status: 'active' })
  if (op === 'cancel') return savePlan(p, plan, instalments.map((i) => (i.status === 'paid' ? i : { ...i, status: 'cancelled' as const })), { status: 'cancelled' })
  if (op === 'shift') {
    const days = Math.round(o.days ?? 0)
    if (!days || Math.abs(days) > 120) throw new PlanError('Enter how many days to move the payments (up to 120).')
    return savePlan(p, plan, shiftUnpaid(instalments, days).map((i) => (i.status === 'failed' || i.status === 'overdue' ? { ...i, status: 'scheduled' as const, attempts: 0, nextAttemptAt: null } : i)))
  }
  const idx = instalments.findIndex((i) => i.n === o.n)
  if (idx < 0 || instalments[idx].status === 'paid') throw new PlanError('That payment is already paid.')
  instalments[idx] = { ...instalments[idx], status: 'paid', paidAt: new Date().toISOString(), paidVia: 'manual', nextAttemptAt: null, lastError: `Marked paid by ${o.by.firstName ?? o.by.email}` }
  return savePlan(p, plan, instalments, { status: plan.status === 'overdue' ? 'active' : plan.status })
}

export { planSchedule, planTotals }
