/**
 * Management → Term setup: loads one Academy term (its dates, its term program and training times) and
 * saves each step. The checks and suggestions are in term-setup.ts (pure).
 */
import type { Payload } from 'payload'
import type { AcademyTerm, AcademyTermSlot, Program } from '@/payload-types'
import { localToUtc, localYmd } from '../../lib/time'
import { WEEKDAYS } from '../constants'
import { ageGroupsOf, keyFromLabel, type AgeGroup, type GroupSlot } from './age-groups'
import { carryGroups, groupSessionRange, setupSteps, suggestedNoSessionDates } from './term-setup'
import { clashMap } from './board-data'
import { pickWindow } from './year-picks'

const q = { overrideAccess: true, depth: 0 } as const
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const DAY_MS = 86_400_000

export class SetupError extends Error {}

/** School terms worth setting up: from the one running now onwards. */
export async function setupTermList(p: Payload, now = new Date()) {
  const { docs } = await p.find({ ...q, collection: 'academy-terms', where: { category: { not_equals: 'school-holidays' }, endDate: { greater_than: new Date(now.getTime() - 14 * DAY_MS).toISOString() } }, sort: 'startDate', limit: 8, pagination: false })
  return docs
}

async function termProgram(p: Payload, termId: number) {
  return ((await p.find({ ...q, collection: 'programs', where: { academyTerm: { equals: termId }, type: { equals: 'academy-term' } }, sort: 'createdAt', limit: 1, pagination: false })).docs[0] ?? null) as Program | null
}

async function programSlots(p: Payload, programId: number) {
  return (await p.find({ ...q, collection: 'academy-term-slots', where: { program: { equals: programId } }, limit: 200, pagination: false })).docs as AcademyTermSlot[]
}

/** The most recent earlier term set up with age groups (to copy from), and how many years later this term is. */
async function copySource(p: Payload, term: AcademyTerm, programId: number | null) {
  const { docs } = await p.find({ ...q, collection: 'programs', where: { type: { equals: 'academy-term' }, pricingMode: { equals: 'age-groups' }, startDate: { less_than: term.startDate }, ...(programId ? { id: { not_equals: programId } } : {}) }, sort: '-startDate', limit: 5, pagination: false })
  const src = (docs as Program[]).find((d) => (d.ageGroups ?? []).length)
  if (!src) return null
  const years = Number(term.startDate.slice(0, 4)) - Number(String(src.startDate).slice(0, 4))
  return { id: src.id, title: src.title, years }
}

export type SetupData = Awaited<ReturnType<typeof loadSetup>>

export async function loadSetup(p: Payload, termId: number, now = new Date()) {
  const term = (await p.findByID({ ...q, collection: 'academy-terms', id: termId, disableErrors: true })) as AcademyTerm | null
  if (!term || term.category === 'school-holidays') return null
  const program = await termProgram(p, term.id)
  const slots = program ? await programSlots(p, program.id) : []
  const termDates = { startDate: term.startDate, endDate: term.endDate, noSessionDates: program?.noSessionDates ?? [] }
  const groups: AgeGroup[] = program?.pricingMode === 'age-groups' ? ageGroupsOf(program) : []
  const steps = setupSteps({ ...termDates, availabilityDeadline: term.availabilityDeadline }, program, slots as GroupSlot[], now)
  const ranges = Object.fromEntries(groups.map((g) => [g.key, groupSessionRange(g, slots as GroupSlot[], termDates)]))
  const { totalDocs: paid } = program ? await p.count({ ...q, collection: 'academy-registrations', where: { program: { equals: program.id }, status: { in: ['paid', 'pending_payment'] } } }) : { totalDocs: 0 }
  return {
    term,
    program,
    slots: slots.sort((a, b) => WEEKDAYS.indexOf(a.weekday as never) - WEEKDAYS.indexOf(b.weekday as never) || a.startTime.localeCompare(b.startTime)),
    groups,
    ranges,
    steps,
    paid,
    suggestions: program ? suggestedNoSessionDates(term, program.noSessionDates) : [],
    source: await copySource(p, term, program?.id ?? null),
  }
}

// ── Step 1: dates ───────────────────────────────────────────────────────────────────────────

const YMD = /^\d{4}-\d{2}-\d{2}$/

/** First and last day + the coach availability deadline. Term programs linked to the term follow its dates. */
export async function saveDates(p: Payload, termId: number, d: { start: string; end: string; deadline: string; deadlineTime?: string }) {
  if (!YMD.test(d.start) || !YMD.test(d.end)) throw new SetupError('Choose the first and last day.')
  if (d.end < d.start) throw new SetupError('The last day is before the first day.')
  if (!YMD.test(d.deadline)) throw new SetupError('Choose the coach availability deadline.')
  if (d.deadline > d.start) throw new SetupError('The availability deadline should be before the term starts.')
  await p.update({ ...q, collection: 'academy-terms', id: termId, data: { startDate: localToUtc(d.start, '00:00').toISOString(), endDate: localToUtc(d.end, '00:00').toISOString(), availabilityDeadline: localToUtc(d.deadline, d.deadlineTime || '20:00').toISOString() } })
  const { docs } = await p.find({ ...q, collection: 'programs', where: { academyTerm: { equals: termId }, type: { in: ['academy-term', 'toddler'] } }, limit: 50, pagination: false })
  for (const prog of docs) await p.update({ ...q, collection: 'programs', id: prog.id, data: { academyTerm: termId } })
}

/** Add no-session dates (skipping any already there). */
export async function addNoSessionDates(p: Payload, programId: number, add: { date: string; reason?: string }[]) {
  const prog = (await p.findByID({ ...q, collection: 'programs', id: programId })) as Program
  const have = new Set((prog.noSessionDates ?? []).map((n) => localYmd(new Date(n.date))))
  const fresh = add.filter((n) => YMD.test(n.date) && !have.has(n.date))
  if (!fresh.length) throw new SetupError('That date is already a no-session date.')
  const start = prog.startDate ? localYmd(new Date(prog.startDate)) : null
  const end = prog.endDate ? localYmd(new Date(prog.endDate)) : null
  const outside = fresh.find((n) => (start && n.date < start) || (end && n.date > end))
  if (outside) throw new SetupError(`${outside.date} isn’t in the term.`)
  const list = [...(prog.noSessionDates ?? []).map((n) => ({ date: n.date, reason: n.reason, groups: n.groups })), ...fresh.map((n) => ({ date: localToUtc(n.date, '00:00').toISOString(), reason: n.reason?.trim() || null }))]
  list.sort((a, b) => a.date.localeCompare(b.date))
  await p.update({ ...q, collection: 'programs', id: programId, data: { noSessionDates: list } })
  return fresh.length
}

export async function removeNoSessionDate(p: Payload, programId: number, ymd: string) {
  const prog = (await p.findByID({ ...q, collection: 'programs', id: programId })) as Program
  const list = (prog.noSessionDates ?? []).filter((n) => localYmd(new Date(n.date)) !== ymd)
  await p.update({ ...q, collection: 'programs', id: programId, data: { noSessionDates: list.map((n) => ({ date: n.date, reason: n.reason, groups: n.groups })) } })
}

// ── Step 2: the term program, age groups and prices ─────────────────────────────────────────

async function uniqueSlug(p: Payload, base: string) {
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`
    if (!(await p.count({ collection: 'programs', where: { slug: { equals: slug } }, overrideAccess: true })).totalDocs) return slug
  }
  return `${base}-${Date.now()}`
}

/** A draft term program for a term that hasn't got one (per session, by age group). */
export async function createTermProgram(p: Payload, termId: number) {
  const term = (await p.findByID({ ...q, collection: 'academy-terms', id: termId })) as AcademyTerm
  if (await termProgram(p, termId)) throw new SetupError(`${term.name} already has a term program.`)
  const season = term.period === 'term-2' || term.period === 'term-3'
  const prog = await p.create({
    ...q,
    collection: 'programs',
    data: {
      title: `Academy ${term.name}`,
      slug: await uniqueSlug(p, `academy-${keyFromLabel(term.name)}`),
      type: 'academy-term',
      brand: 'academy',
      status: 'draft',
      academyTerm: term.id,
      summary: 'Weekly Foundation Academy training in small groups, with an individual development plan and end-of-term review.',
      pricingMode: 'age-groups',
      perWeek: season ? '1' : '1-2',
      autoOpen: true,
    } as never,
  })
  return prog.id
}

/** Older terms ($400 a term, or one price per session): new bookings use the age-group prices and the new booking page. */
export async function switchToAgeGroups(p: Payload, programId: number) {
  await p.update({ ...q, collection: 'programs', id: programId, data: { pricingMode: 'age-groups' } })
}

export type GroupRow = { key?: string; label: string; years: string; price1: string; price2: string; remove?: boolean }

const money = (raw: string, label: string) => {
  const t = raw.replace(/[$,\s]/g, '')
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0 || n > 1000) throw new SetupError(`${label}: enter a price per session, e.g. 25.`)
  return Math.round(n * 100) / 100
}

/** Pure: the table's rows → age groups (years "2017, 2016" or "2016-2017"), with the reasons a row can't be saved. */
export function parseGroupRows(rows: GroupRow[]) {
  const out: { key?: string; label: string; birthYears: number[]; price1: number | null; price2: number | null }[] = []
  for (const r of rows) {
    if (r.remove) continue
    const label = r.label.trim()
    if (!label && !r.years.trim()) continue
    if (!label) throw new SetupError('Each age group needs a name, e.g. U7.')
    const ys = new Set<number>()
    for (const part of r.years.split(/[,\s]+/).filter(Boolean)) {
      const m = part.match(/^(\d{4})(?:[-–](\d{4}))?$/)
      if (!m) throw new SetupError(`${label}: years of birth like 2016, 2017 (or 2013-2015).`)
      const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])]
      for (let y = Math.min(a, b); y <= Math.max(a, b); y++) ys.add(y)
    }
    if (!ys.size) throw new SetupError(`${label}: add the years of birth.`)
    if ([...ys].some((y) => y < 1990 || y > 2100)) throw new SetupError(`${label}: check the years of birth.`)
    out.push({ ...(r.key ? { key: r.key } : {}), label, birthYears: [...ys].sort((x, y) => y - x), price1: money(r.price1, `${label} (1 a week)`), price2: money(r.price2, `${label} (2 a week)`) })
  }
  return out
}

/** Save the age groups table and "Sessions a week offered". A group with training times or bookings can't be removed. */
export async function saveGroups(p: Payload, programId: number, rows: GroupRow[], perWeek: '1-2' | '1') {
  const prog = (await p.findByID({ ...q, collection: 'programs', id: programId })) as Program
  const groups = parseGroupRows(rows)
  const removed = (prog.ageGroups ?? []).filter((g) => g.key && !groups.some((x) => x.key === g.key))
  for (const g of removed) {
    const { totalDocs: times } = await p.count({ ...q, collection: 'academy-term-slots', where: { program: { equals: programId }, ageGroup: { equals: g.key } } })
    if (times) throw new SetupError(`${g.label} has training times — remove them first (Training times below).`)
  }
  await p.update({ ...q, collection: 'programs', id: programId, data: { ageGroups: groups, perWeek, pricingMode: 'age-groups' } as never })
}

/**
 * Copy age groups, prices and training times from an earlier term: groups only when this term has none yet;
 * training times only for groups that have none. Years of birth move on by the years between the terms.
 */
export async function copyFromTerm(p: Payload, programId: number, sourceId: number) {
  const [prog, src] = (await Promise.all([p.findByID({ ...q, collection: 'programs', id: programId }), p.findByID({ ...q, collection: 'programs', id: sourceId })])) as [Program, Program]
  if (src.type !== 'academy-term' || !(src.ageGroups ?? []).length) throw new SetupError('That term has no age groups to copy.')
  const years = Number(String(prog.startDate).slice(0, 4)) - Number(String(src.startDate).slice(0, 4))
  let groupsCopied = 0
  if (!(prog.ageGroups ?? []).length) {
    const carried = carryGroups(ageGroupsOf(src), years)
    await p.update({ ...q, collection: 'programs', id: programId, data: { ageGroups: carried, pricingMode: 'age-groups' } as never })
    groupsCopied = carried.length
  }
  const fresh = (await p.findByID({ ...q, collection: 'programs', id: programId })) as Program
  const keys = new Set((fresh.ageGroups ?? []).map((g) => g.key))
  const mine = await programSlots(p, programId)
  const hasTimes = new Set(mine.map((s) => s.ageGroup))
  let timesCopied = 0
  for (const s of await programSlots(p, sourceId)) {
    if (s.active === false || !s.ageGroup || !keys.has(s.ageGroup) || hasTimes.has(s.ageGroup)) continue
    await p.create({ ...q, collection: 'academy-term-slots', data: { program: programId, ageGroup: s.ageGroup, weekday: s.weekday, startTime: s.startTime, endTime: s.endTime, venue: s.venue, capacity: s.capacity, birthYears: [], active: true } as never })
    timesCopied++
  }
  return { groupsCopied, timesCopied }
}

// ── Step 3: training times ──────────────────────────────────────────────────────────────────

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
export type SlotInput = { ageGroup: string; weekday: string; start: string; end: string; capacity: string }

function slotData(d: SlotInput) {
  if (!(WEEKDAYS as readonly string[]).includes(d.weekday)) throw new SetupError('Choose the day.')
  if (!TIME.test(d.start) || !TIME.test(d.end)) throw new SetupError('Times like 17:00 and 18:15.')
  if (d.end <= d.start) throw new SetupError('The finish time is before the start time.')
  const cap = d.capacity.trim() === '' ? null : Number(d.capacity)
  if (cap !== null && !(Number.isInteger(cap) && cap >= 1 && cap <= 200)) throw new SetupError('Places: a whole number, or blank for no limit.')
  return { ageGroup: d.ageGroup, weekday: d.weekday, startTime: d.start, endTime: d.end, capacity: cap }
}

export async function addSlot(p: Payload, programId: number, d: SlotInput) {
  await p.create({ ...q, collection: 'academy-term-slots', data: { program: programId, ...slotData(d), birthYears: [], active: true } as never })
}

/** Change a training time. Families already booked on it are emailed and texted about the change (as from the admin). */
export async function updateSlot(p: Payload, slotId: number, d: SlotInput) {
  const s = (await p.findByID({ ...q, collection: 'academy-term-slots', id: slotId })) as AcademyTermSlot
  const data = slotData({ ...d, ageGroup: s.ageGroup ?? d.ageGroup })
  await p.update({ ...q, collection: 'academy-term-slots', id: slotId, data: { weekday: data.weekday, startTime: data.startTime, endTime: data.endTime, capacity: data.capacity } as never })
}

/** Remove a training time nobody is booked on; one with bookings stops taking new ones instead. */
export async function removeSlot(p: Payload, slotId: number) {
  const { totalDocs } = await p.count({ ...q, collection: 'academy-registrations', where: { slot: { equals: slotId }, status: { in: ['paid', 'pending_payment', 'offered'] } } })
  if (totalDocs) {
    await p.update({ ...q, collection: 'academy-term-slots', id: slotId, data: { active: false }, context: { skipNotify: true } })
    return 'stopped' as const
  }
  await p.delete({ ...q, collection: 'academy-term-slots', id: slotId })
  return 'removed' as const
}

export async function reopenSlot(p: Payload, slotId: number) {
  await p.update({ ...q, collection: 'academy-term-slots', id: slotId, data: { active: true }, context: { skipNotify: true } })
}

// ── Step 4: open bookings ───────────────────────────────────────────────────────────────────

/** When bookings open by themselves (local date + time), or no automatic opening. */
export async function saveOpening(p: Payload, programId: number, d: { date: string; time: string; auto: boolean }) {
  if (d.auto && !YMD.test(d.date)) throw new SetupError('Choose the date bookings open.')
  const opensAt = YMD.test(d.date) ? localToUtc(d.date, TIME.test(d.time) ? d.time : '09:00').toISOString() : null
  await p.update({ ...q, collection: 'programs', id: programId, data: { opensAt, autoOpen: d.auto } })
}

export async function setOpen(p: Payload, programId: number, open: boolean) {
  const prog = (await p.findByID({ ...q, collection: 'programs', id: programId })) as Program
  if (open && prog.pricingMode !== 'age-groups') throw new SetupError('Switch the term to age-group pricing first (step 2).')
  await p.update({ ...q, collection: 'programs', id: programId, data: { status: open ? 'open' : 'draft', ...(open ? {} : { autoOpen: false }) } })
}


// ── Step 4: coaches (the pickers use Management → Academy terms' actions) ──────────────────────

/** Coaches to choose from, clash / away warnings, who's booked on each time and group, and availability given. */
export async function loadCoaching(p: Payload, term: AcademyTerm, program: Program, slots: AcademyTermSlot[]) {
  const [{ docs: coachDocs }, { docs: regs }, { totalDocs: submitted }] = await Promise.all([
    p.find({ ...q, collection: 'academy-coaches', where: { active: { equals: true } }, sort: 'displayName', limit: 200, pagination: false }),
    slots.length ? p.find({ ...q, collection: 'academy-registrations', where: { slot: { in: slots.map((s) => s.id) }, status: { in: ['paid', 'pending_payment'] } }, limit: 5000, pagination: false, select: { slot: true, groupId: true } }) : Promise.resolve({ docs: [] as { slot?: unknown; groupId?: string | null }[] }),
    p.count({ ...q, collection: 'academy-availability', where: { term: { equals: term.id }, submittedAt: { exists: true } } }),
  ])
  const coaches = coachDocs.map((c) => ({ id: c.id, name: c.displayName }))
  const clashes = await clashMap(p, program, slots, new Map(coaches.map((c) => [c.id, c.name])))
  const booked = new Map<string, number>()
  for (const r of regs) {
    const sid = idOf(r.slot)
    booked.set(String(sid), (booked.get(String(sid)) ?? 0) + 1)
    if (r.groupId) booked.set(`${sid}:${r.groupId}`, (booked.get(`${sid}:${r.groupId}`) ?? 0) + 1)
  }
  return { coaches, clashes, booked, submitted }
}

// ── The whole year ──────────────────────────────────────────────────────────────────────────

/** Years with school terms worth setting up (for the "Whole year" tabs). */
export const setupYears = (terms: Pick<AcademyTerm, 'startDate'>[]) => [...new Set(terms.map((t) => Number(localYmd(new Date(t.startDate)).slice(0, 4))))].sort()

/** A year's four terms side by side, and its full-year program with the families still to pick their days. */
export async function loadYear(p: Payload, year: number, now = new Date()) {
  const { docs: terms } = await p.find({ ...q, collection: 'academy-terms', where: { year: { equals: year }, category: { not_equals: 'school-holidays' } }, sort: 'startDate', limit: 8, pagination: false })
  const rows = []
  for (const t of terms as AcademyTerm[]) {
    const d = await loadSetup(p, t.id, now)
    if (!d) continue
    const { program, slots } = d
    const active = slots.filter((s) => s.active !== false)
    const announcement = program ? (await p.find({ ...q, collection: 'announcements', where: { program: { equals: program.id }, kind: { equals: 'open' } }, sort: '-createdAt', limit: 1, pagination: false })).docs[0] ?? null : null
    rows.push({
      ...d,
      places: active.length && active.every((s) => s.capacity) ? active.reduce((n, s) => n + (s.capacity ?? 0), 0) : null,
      announcement: announcement ? { id: announcement.id, status: announcement.status, scheduledFor: announcement.scheduledFor ?? null, sentAt: announcement.sentAt ?? null } : null,
      picks: pickWindow(t),
    })
  }
  const programIds = rows.map((r) => r.program?.id).filter(Boolean) as number[]
  const fy = programIds.length ? ((await p.find({ ...q, collection: 'programs', where: { type: { equals: 'academy-year' }, yearPrograms: { in: programIds } }, sort: '-createdAt', limit: 1, pagination: false })).docs[0] as Program | undefined) ?? null : null
  // Full-year families: one per child (2-a-week terms have a row per night)
  const kids = async (where: Record<string, unknown>) => {
    const { docs } = await p.find({ ...q, collection: 'academy-registrations', where: { fullYear: { equals: true }, ...where }, limit: 5000, pagination: false, select: { account: true, player: true } })
    return new Set(docs.map((r) => `${idOf(r.account)}|${r.player?.firstName}|${r.player?.dateOfBirth}`.toLowerCase())).size
  }
  const first = rows[0]?.program
  const fullYear = fy
    ? {
        id: fy.id,
        title: fy.title,
        status: fy.status,
        discountPct: fy.discountPct ?? 10,
        players: first ? await kids({ program: { equals: first.id }, status: { equals: 'paid' } }) : 0,
        later: await Promise.all(rows.slice(1).filter((r) => r.program).map(async (r) => ({
          term: r.term.name,
          opens: r.picks?.opens.toISOString() ?? null,
          waiting: await kids({ program: { equals: r.program!.id }, status: { equals: 'paid' }, yearPick: { equals: 'waiting' } }),
          toPlace: await kids({ program: { equals: r.program!.id }, status: { equals: 'paid' }, slot: { exists: false }, yearPick: { equals: 'to-place' } }),
        }))),
      }
    : null
  return { year, rows, fullYear }
}
