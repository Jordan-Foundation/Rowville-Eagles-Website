import type { Payload } from 'payload'
import type { Program, ScholarshipApplication, SelectionEntry, SelectionRound, Squad, User } from '@/payload-types'
import { sendEmail } from '../../lib/email'
import { emailLayout, esc } from '../../lib/email-templates'
import { formatAUD } from '../../lib/format'
import { siteUrl } from '../../lib/payments'
import { DEFAULT_DECISION_EMAILS } from './collections'
import { planSettings } from './plans'

/**
 * Scholarships for Rowville Eagles registration. Families apply from the registration page; only directors (users
 * with "Can see scholarships") see applications, amounts and decisions. Nothing shows on player or team screens:
 * while an application is reviewed the place is simply held (no "NP", no payment reminders, not released).
 */

const q = { overrideAccess: true } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
export class ScholarshipError extends Error {}
const r2 = (n: number) => Math.round(n * 100) / 100

export type ApplyInput = { parentName: string; email: string; mobile: string; players: string; supportLevel: 'full' | 'part' | 'unsure'; situation?: string; wantsPlan?: 'yes' | 'no' | null; other?: string }

/** The registration fee for an entry, before any scholarship. */
export async function registrationFee(p: Payload, e: SelectionEntry) {
  const round = (typeof e.round === 'object' ? e.round : await p.findByID({ collection: 'selection-rounds', id: e.round, depth: 1, ...q })) as SelectionRound
  const program = (round.program && typeof round.program === 'object' ? round.program : e.registrationProgram && typeof e.registrationProgram === 'object' ? e.registrationProgram : null) as Program | null
  const squad = e.squad && typeof e.squad === 'object' ? (e.squad as Squad) : null
  const { feeFor } = await import('../../selections/payment')
  return feeFor(round, squad, program)
}

/** Directors: the people who see applications (and get the "new application" email). */
async function directors(p: Payload) {
  const { docs } = await p.find({ collection: 'users', where: { canSeeScholarships: { equals: true } }, limit: 20, depth: 0, ...q, pagination: false })
  return docs as User[]
}

export async function applyForScholarship(p: Payload, e: SelectionEntry, input: ApplyInput) {
  if (e.status === 'registered') throw new ScholarshipError('This registration is already paid.')
  const { docs: open } = await p.find({ collection: 'scholarship-applications', where: { entry: { equals: e.id }, status: { equals: 'new' } }, limit: 1, depth: 0, ...q })
  if (open[0]) return open[0]
  const fee = await registrationFee(p, e)
  const app = await p.create({
    collection: 'scholarship-applications',
    ...q,
    data: {
      reference: `SA-${e.reference}`,
      entry: e.id,
      account: rel(e.account) ?? undefined,
      parentName: input.parentName.slice(0, 120),
      email: input.email.slice(0, 200),
      mobile: input.mobile.slice(0, 40),
      players: input.players.slice(0, 200),
      supportLevel: input.supportLevel,
      situation: input.situation?.slice(0, 3000) || undefined,
      wantsPlan: input.wantsPlan ?? undefined,
      other: input.other?.slice(0, 2000) || undefined,
      fee,
      status: 'new',
    },
  })
  // Hold the place while it's reviewed — quietly (only directors can see why)
  await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { heldForReview: true } })
  const s = await planSettings(p)
  const html = emailLayout('club', [
    {
      heading: 'Thanks — we’ve got your application',
      intro: `Hi ${esc(input.parentName.split(' ')[0] || 'there')} — thank you for reaching out. The club will be in touch ${esc(s.reviewTimeframe)}.`,
      after: `${esc(e.player.firstName)}’s place is held while we review your application, so there’s nothing you need to do in the meantime.<br><br>Your application is confidential — it’s only seen by the club’s directors. If you have any questions, just reply to this email.`,
    },
  ])
  await sendEmail(p, { to: input.email, subject: 'We’ve received your application', html, sender: 'club', userId: rel(e.account) ?? undefined })
  // Management is told there's a new application — with no personal details
  const { record } = await import('../../staff-feed/service')
  await record(p, `scholarship:${app.id}:new`, { kind: 'payment', title: 'New scholarship application received', detail: 'Directors: see Finance → Scholarships', href: '/management/finance/scholarships' })
  const note = emailLayout('club', [{ heading: 'New scholarship application received', intro: 'A family has applied for help with Rowville Eagles registration.', cta: { label: 'Review applications', href: `${siteUrl()}/management/finance/scholarships` } }])
  for (const d of await directors(p)) if (d.email) await sendEmail(p, { to: d.email, subject: 'New scholarship application received', html: note, sender: 'club', userId: d.id })
  return app
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m))
const paragraphs = (text: string) => text.split(/\n\s*\n/).map((x) => `<p style="margin:0 0 14px">${esc(x.trim()).replace(/\n/g, '<br>')}</p>`).join('')

async function decisionEmail(p: Payload, app: ScholarshipApplication, e: SelectionEntry, kind: 'full' | 'partial' | 'declined', o: { covered?: number; remaining?: number }) {
  const s = await p.findGlobal({ slug: 'scholarship-settings', depth: 0, ...q }).catch(() => null)
  const t = { ...DEFAULT_DECISION_EMAILS, ...Object.fromEntries(Object.entries(s ?? {}).filter(([, v]) => typeof v === 'string' && v.trim())) } as typeof DEFAULT_DECISION_EMAILS
  const vars = { parent: (app.parentName ?? e.contact.firstName).split(' ')[0], player: e.player.firstName, covered: formatAUD(o.covered ?? 0), remaining: formatAUD(o.remaining ?? 0) }
  const subject = fill(t[`${kind}Subject`], vars)
  const body = fill(t[`${kind}Body`], vars)
  const { payUrl } = await import('../../selections/payment')
  const html = emailLayout('club', [{ heading: kind === 'full' ? 'Good news' : `About ${e.player.firstName}’s registration`, intro: '', after: paragraphs(body), ...(kind === 'full' ? {} : { cta: { label: kind === 'partial' ? `Pay the remaining ${formatAUD(o.remaining ?? 0)}` : 'Go to registration', href: payUrl(e) } }) }])
  await sendEmail(p, { to: app.email || e.contact.email, subject, html, sender: 'club', userId: rel(e.account) ?? undefined })
}

/** Directors' decision: full, part (amount covered) or declined. */
export async function decide(p: Payload, id: number, decision: 'full' | 'partial' | 'declined', o: { amount?: number; by: User }) {
  const app = (await p.findByID({ collection: 'scholarship-applications', id, depth: 0, ...q })) as ScholarshipApplication
  if (app.status !== 'new') throw new ScholarshipError('This application has already been decided.')
  const e = (await p.findByID({ collection: 'selection-entries', id: rel(app.entry)!, depth: 2, ...q, showHiddenFields: true })) as SelectionEntry
  const fee = await registrationFee(p, e)
  const round = e.round as SelectionRound
  const now = new Date()
  const season = round?.season ?? now.getFullYear()
  const decided = { decidedBy: o.by.id, decidedAt: now.toISOString() }

  if (decision === 'full') {
    // A $0 registration, confirmed the normal way: registered, shirt number, team page, preferences
    const program = (round.program && typeof round.program === 'object' ? round.program : e.registrationProgram && typeof e.registrationProgram === 'object' ? e.registrationProgram : null) as Program | null
    if (!program) throw new ScholarshipError('This round has no registration program set.')
    const { newReference, confirmPayment } = await import('../../lib/payments')
    const reference = newReference('club')
    const booking = await p.create({ collection: 'bookings', ...q, data: { reference, program: program.id, status: 'pending', payee: 'club', amount: 0, scholarshipApplied: true, bookingType: 'enrolment', birthYear: e.playingBirthYear ?? e.birthYear, account: rel(e.account) ?? undefined, participant: rel(e.participant) ?? undefined, selectionEntry: e.id, contact: e.contact, player: { firstName: e.player.firstName, lastName: e.player.lastName, dateOfBirth: e.player.dateOfBirth, teamName: (e.squad as Squad | null)?.name } } })
    await p.create({ collection: 'scholarship-credits', ...q, data: { entry: e.id, application: app.id, booking: booking.id, amount: fee, season, createdBy: o.by.id } })
    await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { heldForReview: false, scholarshipCredit: fee } })
    await confirmPayment(p, 'booking', reference)
    await p.update({ collection: 'scholarship-applications', id, ...q, data: { status: 'approved_full', amountApproved: fee, ...decided } })
    await decisionEmail(p, app, e, 'full', { covered: fee, remaining: 0 })
    return { covered: fee, remaining: 0 }
  }

  const { dueDate } = await import('../../selections/payment')
  const due = dueDate(now, round?.paymentDeadlineDays)
  if (decision === 'partial') {
    const amount = r2(o.amount ?? 0)
    if (!(amount > 0 && amount < fee)) throw new ScholarshipError(`Enter the amount the club will cover — more than $0 and less than the full ${formatAUD(fee)}.`)
    await p.create({ collection: 'scholarship-credits', ...q, data: { entry: e.id, application: app.id, amount, season, createdBy: o.by.id } })
    await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { heldForReview: false, scholarshipCredit: amount, paymentDueAt: due, remindersSent: [] } })
    await p.update({ collection: 'scholarship-applications', id, ...q, data: { status: 'approved_partial', amountApproved: amount, ...decided } })
    const fresh = (await p.findByID({ collection: 'selection-entries', id: e.id, depth: 1, ...q, showHiddenFields: true })) as SelectionEntry
    await decisionEmail(p, app, fresh, 'partial', { covered: amount, remaining: r2(fee - amount) })
    return { covered: amount, remaining: r2(fee - amount) }
  }

  await p.update({ collection: 'selection-entries', id: e.id, ...q, context: { skipOffer: true }, data: { heldForReview: false, paymentDueAt: due, remindersSent: [] } })
  await p.update({ collection: 'scholarship-applications', id, ...q, data: { status: 'declined', amountApproved: 0, ...decided } })
  const fresh = (await p.findByID({ collection: 'selection-entries', id: e.id, depth: 1, ...q, showHiddenFields: true })) as SelectionEntry
  await decisionEmail(p, app, fresh, 'declined', {})
  return { covered: 0, remaining: fee }
}

/** Season summary for directors: how many, how much, and the fund left. */
export async function scholarshipSummary(p: Payload, season: number) {
  const [{ docs: credits }, s] = await Promise.all([
    p.find({ collection: 'scholarship-credits', where: { season: { equals: season } }, limit: 5000, depth: 0, ...q, pagination: false }),
    p.findGlobal({ slug: 'scholarship-settings', depth: 0, ...q }).catch(() => null),
  ])
  const total = r2(credits.reduce((t, c) => t + (c.amount ?? 0), 0))
  const families = new Set(credits.map((c) => rel(c.entry))).size
  const fund = (s as { fund?: number | null } | null)?.fund ?? null
  return { count: families, total, fund, remaining: fund !== null ? r2(fund - total) : null }
}
