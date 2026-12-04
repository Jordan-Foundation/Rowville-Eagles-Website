/**
 * Academy full year in the card booking flow: 2 a week in Terms 1 & 4, 1 a week in Terms 2 & 3, paid at
 * booking. Term 1 days are chosen then; each later term's day(s) are picked 4 weeks before it starts
 * (see year-picks.ts for the rules). The daily job opens the picks, reminds, and places anyone who hasn't.
 */
import type { Payload } from 'payload'
import type { AcademyRegistration, AcademyTermSlot, Program, User } from '../../payload-types'
import { emailLayout, esc } from '../../lib/email-templates'
import { sendEmail } from '../../lib/email'
import { formatAUD, formatDate } from '../../lib/format'
import { sendSms } from '../../lib/sms'
import { birthYearOf } from '../../lib/age-groups'
import { groupRate, usesAgeGroupPricing } from './age-groups'
import { optionForYear, termOptions, type GroupOption, type SlotOption, type TermOptions } from './booking-options'
import { FULL_YEAR_DISCOUNT_DEFAULT, fullYearQuote } from './pricing'
import { WEEKDAYS } from '../constants'
import { fallbackChoice, laterCharge, pickChoices, pickCredit, pickWindow, splitAmount, YEAR_PATTERN, type LaterCharge } from './year-picks'

const q = { overrideAccess: true, depth: 0 } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const round = (n: number) => Math.round(n * 100) / 100
const DAY = 86_400_000
const dayName = (iso: string) => formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })

/** The open full-year program whose Term 1 is this term (all four terms priced by age group), terms in date order. */
export async function fullYearFor(p: Payload, term: Pick<Program, 'id'>) {
  const { docs } = await p.find({ pagination: false, collection: 'programs', where: { type: { equals: 'academy-year' }, status: { equals: 'open' } }, limit: 10, ...q })
  for (const year of docs) {
    const ids = (year.yearPrograms ?? []).map(rel).filter(Boolean) as number[]
    if (ids.length !== 4 || !ids.includes(term.id)) continue
    const { docs: terms } = await p.find({ pagination: false, collection: 'programs', where: { id: { in: ids } }, limit: 4, ...q })
    terms.sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''))
    if (terms[0]?.id !== term.id || !terms.every((t) => usesAgeGroupPricing(t))) continue
    return { year, terms }
  }
  return null
}

export type FlowYear = { id: number; slug: string; title: string; pct: number; groups: Record<string, LaterCharge[]> }

async function termSlots(p: Payload, programId: number) {
  const { programSlots } = await import('./service')
  return programSlots(p, programId)
}

/** What the booking page shows for the full year: each age group's later-term charges. */
export async function flowYear(p: Payload, term: Program, options: TermOptions): Promise<FlowYear | null> {
  const fy = await fullYearFor(p, term)
  if (!fy) return null
  const later = fy.terms.slice(1)
  const slots = await Promise.all(later.map((t) => termSlots(p, t.id)))
  const groups: Record<string, LaterCharge[]> = {}
  for (const g of options.groups) {
    if (!g.twoAWeek || !g.birthYears.length) continue
    groups[g.key] = later.map((t, i) => laterCharge(t as never, slots[i], g.birthYears[0], YEAR_PATTERN[i + 1], g))
  }
  return { id: fy.year.id, slug: fy.year.slug, title: fy.year.title, pct: fy.year.discountPct ?? FULL_YEAR_DISCOUNT_DEFAULT, groups }
}

type Contact = AcademyRegistration['contact']
type Player = { firstName: string; lastName: string; dateOfBirth: string; medical?: string; emergencyName: string; emergencyPhone: string; photoConsent: boolean }

/**
 * One child's full-year booking: Term 1 on the chosen pair, Terms 2–4 waiting for their picks, all paid
 * by one booking at the year price. Returns the same shape as createTermBooking for a shared checkout.
 */
export async function createYearBooking(
  p: Payload,
  o: { year: Program; terms: Program[]; t1Group: GroupOption; t1Slots: SlotOption[]; birthYear: number; contact: Contact; player: Player; accountId: number; participantId: number | null; checkoutGroup?: string | null; referralCode?: string | null },
) {
  const { newReference } = await import('../../lib/payments')
  const { payeeOf } = await import('./service')
  const [t1, ...later] = o.terms
  const rate1 = groupRate(o.t1Group, 2) ?? 0
  const t1Count = o.t1Slots.reduce((n, s) => n + s.left, 0)
  const t1Amount = round(rate1 * t1Count)
  const laterSlots = await Promise.all(later.map((t) => termSlots(p, t.id)))
  const charges = later.map((t, i) => laterCharge(t as never, laterSlots[i], o.birthYear, YEAR_PATTERN[i + 1], o.t1Group))
  const quote = fullYearQuote([t1Amount, ...charges.map((c) => c.amount)], o.year.discountPct ?? FULL_YEAR_DISCOUNT_DEFAULT)
  const payee = payeeOf(o.year)
  const reference = newReference(payee)
  const booking = await p.create({
    collection: 'bookings',
    ...q,
    data: { reference, referralCode: o.referralCode ?? undefined, checkoutGroup: o.checkoutGroup ?? undefined, program: o.year.id, status: 'pending', payee, amount: quote.total, discount: quote.saving || undefined, birthYear: o.birthYear, account: o.accountId, participant: o.participantId ?? undefined, contact: o.contact, player: { ...o.player } },
  })
  const ratio = quote.sum ? quote.total / quote.sum : 0
  const base = { contact: o.contact, player: o.player, account: o.accountId, participant: o.participantId ?? undefined, booking: booking.id, fullYear: true, status: 'pending_payment' as const }
  const pair = async (ids: number[]) => {
    if (ids.length !== 2) return
    await p.update({ collection: 'academy-registrations', id: ids[0], data: { pairedWith: ids[1] }, ...q })
    await p.update({ collection: 'academy-registrations', id: ids[1], data: { pairedWith: ids[0] }, ...q })
  }
  // Term 1: the chosen pair
  const t1Shares = splitAmount(t1Amount * ratio, o.t1Slots.length)
  const t1Ids: number[] = []
  for (const [i, s] of o.t1Slots.entries()) {
    const reg = await p.create({ collection: 'academy-registrations', showHiddenFields: true, ...q, data: { ...base, program: t1.id, slot: s.id, nights: o.t1Slots.length === 2 ? '2' : '1', amount: t1Shares[i], pricePerSession: rate1, sessionCount: s.left, ageGroup: o.t1Group.label, notes: 'Full year' } })
    t1Ids.push(reg.id)
  }
  await pair(t1Ids)
  // Later terms: charged at the most sessions; the family picks their day(s) 4 weeks before
  for (const [i, c] of charges.entries()) {
    const shares = splitAmount(c.amount * ratio, c.perWeek)
    const ids: number[] = []
    for (const share of shares) {
      const reg = await p.create({
        collection: 'academy-registrations',
        showHiddenFields: true,
        ...q,
        data: { ...base, program: later[i].id, nights: String(c.perWeek) as '1' | '2', amount: share, pricePerSession: c.rate, sessionCount: c.sessions, yearPick: 'waiting', notes: `Full year — ${c.perWeek === 2 ? 'days' : 'day'} picked${c.pickFrom ? ` from ${formatDate(c.pickFrom, { day: 'numeric', month: 'short' })}` : ' before the term'}` },
      })
      ids.push(reg.id)
    }
    await pair(ids)
  }
  await p.update({ collection: 'bookings', id: booking.id, data: { academyRegistration: t1Ids[0] }, ...q })
  const who = `${o.player.firstName} ${o.player.lastName}`
  const lineItems = [
    { name: `${t1.title} — ${who}`, description: `2 sessions a week · ${o.t1Slots.map((s) => `${s.weekday} ${s.time}`).join(' & ')} · ${t1Count} sessions`, unitAmount: t1Amount, quantity: 1 },
    ...charges.map((c) => ({ name: `${c.title} — ${who}`, description: `${c.perWeek} session${c.perWeek === 2 ? 's' : ''} a week · ${c.perWeek === 2 ? 'days' : 'day'} chosen before the term · up to ${c.sessions} sessions`, unitAmount: c.amount, quantity: 1 })),
  ]
  return { booking, reference, payee, amount: quote.total, full: quote.sum, promo: quote.saving > 0 ? { off: quote.saving, label: `Full year — ${quote.pct}% off` } : null, lineItems, quote, charges }
}

/* ---------------- Picking a later term's day(s) ---------------- */

const unitOf = async (p: Payload, reg: AcademyRegistration) => {
  const other = rel(reg.pairedWith)
  const mate = other ? ((await p.findByID({ collection: 'academy-registrations', id: other, ...q, disableErrors: true })) as AcademyRegistration | null) : null
  return [reg, ...(mate && mate.yearPick === reg.yearPick ? [mate] : [])].sort((a, b) => a.id - b.id)
}

async function termState(p: Payload, program: Program, now = new Date()) {
  const { programSlots, slotTaken } = await import('./service')
  const [slots, taken] = await Promise.all([programSlots(p, program.id), slotTaken(p, program.id, now)])
  return { slots, options: termOptions(program, slots, taken, now) }
}

const birthYear = (reg: AcademyRegistration) => reg.playingBirthYear ?? reg.birthYear ?? birthYearOf(reg.player.dateOfBirth)

async function yearOf(p: Payload, reg: AcademyRegistration) {
  const booking = rel(reg.booking) ? await p.findByID({ collection: 'bookings', id: rel(reg.booking)!, ...q, disableErrors: true }) : null
  const year = booking && rel(booking.program) ? ((await p.findByID({ collection: 'programs', id: rel(booking.program)!, ...q, disableErrors: true })) as Program | null) : null
  return { booking, year }
}

/** The last day the family can pick before they're placed (at least 3 days after they were asked). */
export function pickDeadline(term: Pick<Program, 'startDate'>, openedAt?: string | null) {
  const w = pickWindow(term)
  if (!w) return null
  return new Date(Math.max(w.auto.getTime(), openedAt ? new Date(openedAt).getTime() + 3 * DAY : 0))
}

async function familyUser(p: Payload, reg: AcademyRegistration) {
  return rel(reg.account) ? ((await p.findByID({ collection: 'users', id: rel(reg.account)!, ...q, disableErrors: true })) as User | null) : null
}

/**
 * Put a full-year player on their day(s) for a term. Picked by the family, or placed automatically (the only
 * option, or no pick by the deadline). Fewer sessions than they were charged for → account credit.
 */
export async function placeYearPick(p: Payload, rows: AcademyRegistration[], slotIds: number[], how: { by: 'family' | 'only' | 'deadline' }, now = new Date()) {
  const program = (await p.findByID({ collection: 'programs', id: rel(rows[0].program)!, ...q })) as Program
  const { slots, options } = await termState(p, program, now)
  const g = optionForYear(options, birthYear(rows[0]) ?? 0)
  if (!g) return { error: 'There’s no training for this age group this term yet.' as const }
  const all = g.days.flatMap((d) => d.slots)
  const chosen = slotIds.map((id) => all.find((s) => s.id === id)).filter(Boolean) as SlotOption[]
  if (chosen.length !== rows.length || new Set(slotIds).size !== slotIds.length) return { error: 'Please choose again.' as const }
  if (!pickChoices(g, rows.length as 1 | 2).some((c) => c.map((s) => s.id).sort().join() === [...slotIds].sort().join())) return { error: 'Sorry, that day just filled up — please choose another.' as const }
  const ordered = chosen.sort((a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday) || a.startTime.localeCompare(b.startTime))
  const yearPick = how.by === 'family' ? 'picked' : 'auto'
  for (const [i, r] of rows.entries()) await p.update({ collection: 'academy-registrations', id: r.id, data: { slot: ordered[i].id, yearPick, ageGroup: g.label }, ...q })
  // Charged at the most sessions — the difference comes back as credit
  const { year } = await yearOf(p, rows[0])
  const actual = ordered.reduce((n, s) => n + s.all, 0)
  const credit = pickCredit(rows[0].sessionCount ?? actual, actual, rows[0].pricePerSession ?? 0, year?.discountPct ?? FULL_YEAR_DISCOUNT_DEFAULT)
  const user = await familyUser(p, rows[0])
  if (credit.sessions > 0 && user) {
    const { giveCredit } = await import('../credits')
    await giveCredit(p, { account: user.id, sessions: credit.sessions, value: credit.amount, reason: 'adjustment', note: `Full year: ${rows[0].player.firstName} — ${program.title} on ${ordered.map((s) => s.weekday).join(' & ')} has ${actual} sessions (${rows[0].sessionCount} paid for)` })
  }
  await emailPlaced(p, { rows, program, slots: slots.filter((s) => slotIds.includes(s.id)), how: how.by, credit, user })
  return { ok: true as const, credit, slots: ordered }
}

async function emailPlaced(p: Payload, o: { rows: AcademyRegistration[]; program: Program; slots: AcademyTermSlot[]; how: 'family' | 'only' | 'deadline'; credit: { sessions: number; amount: number }; user: User | null }) {
  const { slotRows } = await import('./service')
  const r = o.rows[0]
  const first = r.player.firstName
  const rows: [string, string][] = o.slots.flatMap((s, i) =>
    slotRows(s, o.program)
      .filter(([k]) => i === 0 || !['Age group', 'Location'].includes(k))
      .map(([k, v]) => [o.slots.length === 2 && k !== 'Age group' && k !== 'Location' ? `${k} (${s.weekday.slice(0, 3)})` : k, v] as [string, string]),
  )
  if (o.credit.sessions > 0) rows.push(['Credit', `${formatAUD(o.credit.amount)} added to your account (${o.credit.sessions} session${o.credit.sessions === 1 ? '' : 's'} fewer than you paid for)`])
  const days = o.slots.map((s) => s.weekday).join(' & ')
  const intro =
    o.how === 'family'
      ? `Thanks ${esc(r.contact.firstName)} — ${esc(first)} is booked on ${esc(days)} for ${esc(o.program.title)}.`
      : o.how === 'only'
        ? `There’s only one option for ${esc(first)}’s age group in ${esc(o.program.title)}, so we’ve booked them on ${esc(days)} — nothing for you to do.`
        : `We didn’t hear back, so we’ve kept ${esc(first)} on ${esc(days)} for ${esc(o.program.title)}. If that doesn’t suit, reply to this email and we’ll see what we can do.`
  const html = emailLayout('academy', [{ heading: `${first}’s ${o.program.title} ${o.slots.length === 2 ? 'days' : 'day'}`, intro, rows, after: 'Your account shows every upcoming session.' }])
  await sendEmail(p, { to: r.contact.email, subject: `${first}’s ${o.program.title} training: ${days}`, html, sender: 'academy', userId: o.user?.id })
}

async function askToPick(p: Payload, rows: AcademyRegistration[], program: Program, g: GroupOption, deadline: Date, reminder: boolean) {
  const { siteUrl } = await import('../../lib/payments')
  const r = rows[0]
  const first = r.player.firstName
  const url = `${siteUrl()}/account/academy/pick/${r.id}`
  const what = rows.length === 2 ? '2 days' : 'their day'
  const options = rows.length === 2 ? g.pairs.map(([a, b]) => `${a} & ${b}`).join(', ') : g.days.map((d) => d.weekday).join(', ')
  const user = await familyUser(p, r)
  const html = emailLayout('academy', [{
    heading: reminder ? `Reminder: choose ${first}’s ${program.title} ${rows.length === 2 ? 'days' : 'day'}` : `Choose ${first}’s ${program.title} ${rows.length === 2 ? 'days' : 'day'}`,
    intro: `${esc(first)}’s full year includes ${esc(program.title)}${program.startDate ? ` (starts ${esc(dayName(program.startDate))})` : ''} — ${rows.length === 2 ? '2 sessions' : '1 session'} a week. Please choose ${what} by <strong>${esc(dayName(deadline.toISOString()))}</strong>.`,
    rows: [['Options', options], ['Choose by', dayName(deadline.toISOString())]],
    cta: { label: `Choose ${what}`, href: url },
    after: 'If you don’t choose by then, we’ll keep them on the same day as last term where we can, and email you.',
  }])
  await sendEmail(p, { to: r.contact.email, subject: `${reminder ? 'Reminder: c' : 'C'}hoose ${first}’s ${program.title} ${rows.length === 2 ? 'days' : 'day'}`, html, sender: 'academy', userId: user?.id })
  await sendSms(p, { to: r.contact.phone, kind: 'service', optedOut: user?.smsOptOut, userId: user?.id, body: `${reminder ? 'Reminder: c' : 'C'}hoose ${first}’s ${program.title} training ${rows.length === 2 ? 'days' : 'day'} by ${formatDate(deadline.toISOString(), { weekday: 'short', day: 'numeric', month: 'short' })}: ${url} – Foundation Academy` })
}

async function emailToPlace(p: Payload, rows: AcademyRegistration[], program: Program) {
  const r = rows[0]
  const user = await familyUser(p, r)
  const html = emailLayout('academy', [{ heading: `${r.player.firstName}’s ${program.title} training`, intro: `We’ll confirm ${esc(r.player.firstName)}’s ${rows.length === 2 ? 'days' : 'day'} for ${esc(program.title)} shortly — we’re sorting out a place for them and will email you as soon as it’s done.` }])
  await sendEmail(p, { to: r.contact.email, subject: `${r.player.firstName}’s ${program.title} training`, html, sender: 'academy', userId: user?.id })
}

/** Training days of a player's registrations for one term of the same full-year booking. */
async function daysIn(p: Payload, bookingId: number, programId: number) {
  const { docs } = await p.find({ pagination: false, collection: 'academy-registrations', where: { booking: { equals: bookingId }, program: { equals: programId }, slot: { exists: true }, status: { equals: 'paid' } }, limit: 4, overrideAccess: true, depth: 1 })
  return docs.map((r) => r.slot).filter((s): s is AcademyTermSlot => !!s && typeof s === 'object').map((s) => ({ weekday: s.weekday, startTime: s.startTime }))
}

/** Daily: open picks 4 weeks out, remind 2 weeks out, place anyone left at the deadline (1 week out). */
export async function runYearPicks(p: Payload, now = (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()) {
  const { docs } = await p.find({ pagination: false, collection: 'academy-registrations', where: { fullYear: { equals: true }, yearPick: { equals: 'waiting' }, status: { equals: 'paid' } }, limit: 1000, sort: 'id', ...q })
  const seen = new Set<number>()
  const out = { asked: 0, reminded: 0, placed: 0, toPlace: 0 }
  const programs = new Map<number, Program>()
  for (const reg of docs) {
    if (seen.has(reg.id)) continue
    const rows = await unitOf(p, reg)
    rows.forEach((r) => seen.add(r.id))
    const pid = rel(reg.program)!
    if (!programs.has(pid)) programs.set(pid, (await p.findByID({ collection: 'programs', id: pid, ...q })) as Program)
    const program = programs.get(pid)!
    const w = pickWindow(program)
    if (!w || now < w.opens) continue
    try {
      const { options } = await termState(p, program, now)
      const g = optionForYear(options, birthYear(reg) ?? 0)
      const choices = g ? pickChoices(g, rows.length as 1 | 2) : []
      const deadline = pickDeadline(program, rows[0].pickOpenedAt ?? null)!
      // Only one way to do it: placed, and told
      if (g && choices.length === 1) {
        const r = await placeYearPick(p, rows, choices[0].map((s) => s.id), { by: 'only' }, now)
        if ('ok' in r) out.placed++
        continue
      }
      // Nothing set up for them, or nothing with room
      if (!g || !choices.length) {
        if (now >= w.auto) {
          for (const r of rows) await p.update({ collection: 'academy-registrations', id: r.id, data: { yearPick: 'to-place' }, ...q })
          await emailToPlace(p, rows, program)
          out.toPlace++
        }
        continue
      }
      if (!rows[0].pickOpenedAt) {
        await askToPick(p, rows, program, g, pickDeadline(program, now.toISOString())!, false)
        for (const r of rows) await p.update({ collection: 'academy-registrations', id: r.id, data: { pickOpenedAt: now.toISOString() }, ...q })
        out.asked++
        continue
      }
      if (now >= deadline) {
        const bookingId = rel(reg.booking)!
        const { year } = await yearOf(p, reg)
        const ids = (year?.yearPrograms ?? []).map(rel).filter(Boolean) as number[]
        const { docs: terms } = ids.length ? await p.find({ pagination: false, collection: 'programs', where: { id: { in: ids } }, limit: 4, ...q }) : { docs: [] as Program[] }
        terms.sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''))
        const at = terms.findIndex((t) => t.id === pid)
        const last = at > 0 ? await daysIn(p, bookingId, terms[at - 1].id) : []
        const term1 = terms[0] ? await daysIn(p, bookingId, terms[0].id) : []
        const c = fallbackChoice(g, rows.length as 1 | 2, { last, term1 })
        const r = c ? await placeYearPick(p, rows, c.map((s) => s.id), { by: 'deadline' }, now) : null
        if (r && 'ok' in r) out.placed++
        else {
          for (const x of rows) await p.update({ collection: 'academy-registrations', id: x.id, data: { yearPick: 'to-place' }, ...q })
          await emailToPlace(p, rows, program)
          out.toPlace++
        }
        continue
      }
      if (now >= w.remind && !rows[0].pickRemindedAt && now.getTime() - new Date(rows[0].pickOpenedAt).getTime() > 2 * DAY) {
        await askToPick(p, rows, program, g, deadline, true)
        for (const r of rows) await p.update({ collection: 'academy-registrations', id: r.id, data: { pickRemindedAt: now.toISOString() }, ...q })
        out.reminded++
      }
    } catch (e) {
      p.logger.error({ err: e, msg: `Full-year pick for registration ${reg.id} failed` })
    }
  }
  return out
}

/** The family's pick page: the term, the choices, what each costs against what they paid for. */
export async function pickPage(p: Payload, regId: number, userId: number) {
  const reg = (await p.findByID({ collection: 'academy-registrations', id: regId, ...q, disableErrors: true })) as AcademyRegistration | null
  if (!reg || rel(reg.account) !== userId || !reg.fullYear || !reg.yearPick || reg.status !== 'paid') return null
  const rows = await unitOf(p, reg)
  const program = (await p.findByID({ collection: 'programs', id: rel(reg.program)!, ...q })) as Program
  if (reg.yearPick !== 'waiting') return { state: 'done' as const, reg, rows, program }
  const w = pickWindow(program)
  if (!w || new Date() < w.opens) return { state: 'early' as const, reg, rows, program, opens: w?.opens.toISOString() ?? null }
  const { options } = await termState(p, program)
  const g = optionForYear(options, birthYear(reg) ?? 0)
  const { year } = await yearOf(p, reg)
  const choices = g ? pickChoices(g, rows.length as 1 | 2) : []
  const pct = year?.discountPct ?? FULL_YEAR_DISCOUNT_DEFAULT
  return {
    state: 'open' as const,
    reg,
    rows,
    program,
    group: g,
    deadline: pickDeadline(program, reg.pickOpenedAt ?? null)?.toISOString() ?? null,
    choices: choices.map((c) => {
      const sessions = c.reduce((n, s) => n + s.all, 0)
      return { ids: c.map((s) => s.id), slots: c, sessions, credit: pickCredit(reg.sessionCount ?? sessions, sessions, reg.pricePerSession ?? 0, pct) }
    }),
  }
}
