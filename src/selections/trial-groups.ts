/**
 * Trial groups (pure — unit tested). A trial group is one intake's trial nights, e.g. "U10 Boys" on Tuesday and
 * Thursday. All times are Melbourne/Sydney local.
 *
 * - Attendance is complete when every night in the group has been marked ("Attendance done"), or Management presses
 *   "Mark trials complete". The after-trial emails then go at 7pm that evening (or 2 hours later, if that's later).
 * - Selection is due within N days of the first trial (default 7): 11:59pm the day before the same weekday the next
 *   week. Families are told the next day — the decision date — when outcomes go at 9am.
 */
import { localToUtc, localYmd } from '../lib/time'

const H = 3_600_000
const DAY = 24 * H

/** "2027-02-02" + n days (calendar days, no time zone surprises). */
export function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Deadline (11:59pm local) and decision date from the first trial. Tue 2 Feb → due Mon 8 Feb 11:59pm, told Tue 9 Feb. */
export function selectionDates(firstTrialAt: string | Date, days = 7) {
  const first = localYmd(new Date(firstTrialAt))
  const dueYmd = addDays(first, Math.max(1, days) - 1)
  const dueAt = new Date(localToUtc(dueYmd, '23:59').getTime() + 59_000)
  return { dueYmd, dueAt: dueAt.toISOString(), decisionYmd: addDays(dueYmd, 1) }
}

/** When the after-trial emails go: 7pm on the day attendance was completed, or 2 hours after completion if later. */
export function postTrialSendAt(completedAt: string | Date, o: { hour?: number; delayHours?: number } = {}) {
  const done = new Date(completedAt)
  const evening = localToUtc(localYmd(done), `${String(o.hour ?? 19).padStart(2, '0')}:00`)
  const later = new Date(done.getTime() + (o.delayHours ?? 2) * H)
  return (evening > later ? evening : later).toISOString()
}

/** Outcome release time: the decision date at the set time (default 9am). */
export const outcomeReleaseAt = (decisionYmd: string, time = '09:00') => localToUtc(decisionYmd, time).toISOString()

/** Attendance complete: every night marked done, or completed by hand. */
export function attendanceComplete(sessions: { attendanceDoneAt?: string | null }[], manual?: string | null) {
  if (manual) return true
  return sessions.length > 0 && sessions.every((s) => Boolean(s.attendanceDoneAt))
}

/** Players who withdrew (or whose place is closed or released) before the trial get no after-trial email. */
const SKIP = ['withdrawn', 'closed', 'released']

export type GroupPlayer = { id: number; status: string; attended: boolean; email: string; parent: string; player: string }

/** Who gets which email: attended at least one night → "attended"; registered but present at none → "missed". */
export function classify(players: GroupPlayer[]) {
  return players.filter((p) => !SKIP.includes(p.status)).map((p) => ({ ...p, kind: (p.attended ? 'attended' : 'missed') as 'attended' | 'missed' }))
}

/** "Ava", "Ava and Max", "Ava, Max and Zoe" */
export const joinNames = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** One email per family per kind: siblings in the same group (same parent email) are named together. */
export function familyBatches<T extends { kind: 'attended' | 'missed'; email: string; parent: string; player: string; id: number }>(rows: T[]) {
  type Batch = { kind: T['kind']; email: string; parent: string; players: string[]; ids: number[] }
  const m = new Map<string, Batch>()
  for (const r of rows) {
    const key = `${r.kind}|${r.email.trim().toLowerCase()}`
    const b: Batch = m.get(key) ?? { kind: r.kind, email: r.email.trim(), parent: r.parent, players: [], ids: [] }
    b.players.push(r.player)
    b.ids.push(r.id)
    m.set(key, b)
  }
  return [...m.values()].map((b) => {
    const order = b.players.map((name, i) => ({ name, id: b.ids[i] })).sort((x, y) => x.name.localeCompare(y.name))
    return { ...b, players: order.map((o) => o.name), ids: order.map((o) => o.id), names: joinNames(order.map((o) => o.name)) }
  })
}

/** A trialist counts as decided once they have an outcome (successful / unsuccessful / another trial). */
export type DecisionRow = { attended: boolean; decided: boolean }
export function selectionProgress(rows: DecisionRow[]) {
  const attended = rows.filter((r) => r.attended)
  const decided = attended.filter((r) => r.decided).length
  return { total: attended.length, decided, left: attended.length - decided, complete: decided === attended.length }
}

export type Chip = 'complete' | 'on-track' | 'due-2' | 'due-today' | 'overdue'
export const CHIP_LABEL: Record<Chip, string> = { complete: 'Complete', 'on-track': 'On track', 'due-2': 'Due in 2 days', 'due-today': 'Due today', overdue: 'Overdue' }
export const CHIP_CLASS: Record<Chip, string> = {
  complete: 'border-emerald-400/70 text-emerald-200',
  'on-track': 'border-line text-muted',
  'due-2': 'border-amber-400/70 text-amber-200',
  'due-today': 'border-amber-400 bg-amber-400 text-black',
  overdue: 'border-red-400 bg-red-500/20 text-red-200',
}

/** Status chip for the dashboard. */
export function selectionChip(o: { dueYmd: string; complete: boolean; now: Date }): Chip {
  if (o.complete) return 'complete'
  const today = localYmd(o.now)
  if (today > o.dueYmd) return 'overdue'
  if (today === o.dueYmd) return 'due-today'
  if (today >= addDays(o.dueYmd, -2)) return 'due-2'
  return 'on-track'
}

export type ReminderKey = 'done' | 'meeting-set' | 'meeting-eve' | 'due-2' | 'due-0' | `overdue-${string}` | 'x-am' | 'x-pm'

export type ReminderSettings = {
  time?: string // "09:00"
  xAfternoon?: string // "15:00"
  off?: string[] // reminder kinds switched off: done, meeting-set, meeting-eve, due-2, due-0, overdue, x-day
}

/**
 * Which Management reminders are due now (each sent once; overdue once per day). Nothing once selection is complete,
 * except the "attendance complete" note; the decision-day alert stops once outcomes are released.
 */
export function remindersDue(
  g: { attendanceCompleteAt?: string | null; meetingAt?: string | null; dueYmd: string; decisionYmd: string; complete: boolean; released: boolean; sent: string[] },
  now: Date,
  s: ReminderSettings = {},
): ReminderKey[] {
  if (!g.attendanceCompleteAt) return []
  const off = new Set(s.off ?? [])
  const sent = new Set(g.sent)
  const today = localYmd(now)
  const at = (ymd: string, hhmm: string) => localToUtc(ymd, hhmm).getTime()
  const time = s.time ?? '09:00'
  const out: ReminderKey[] = []
  const add = (k: ReminderKey, kind: string, ok: boolean) => { if (ok && !off.has(kind) && !sent.has(k)) out.push(k) }
  add('done', 'done', true)
  if (!g.complete) {
    add('meeting-set', 'meeting-set', !g.meetingAt && now.getTime() - new Date(g.attendanceCompleteAt).getTime() >= DAY)
    if (g.meetingAt) {
      const eve = addDays(localYmd(new Date(g.meetingAt)), -1)
      add('meeting-eve', 'meeting-eve', today === eve && now.getTime() >= at(eve, time))
    }
    const two = addDays(g.dueYmd, -2)
    add('due-2', 'due-2', today >= two && today < g.dueYmd && now.getTime() >= at(today, time))
    add('due-0', 'due-0', today === g.dueYmd && now.getTime() >= at(today, time))
    if (today > g.dueYmd && now.getTime() >= at(today, time)) add(`overdue-${today}`, 'overdue', true)
  }
  if (!g.released && !g.complete && today === g.decisionYmd) {
    add('x-am', 'x-day', now.getTime() >= at(today, time))
    add('x-pm', 'x-day', now.getTime() >= at(today, s.xAfternoon ?? '15:00'))
  }
  return out
}

/** Reminder wording (email subject / notification title and body). */
export function reminderText(k: ReminderKey, o: { group: string; dueLabel: string; decisionLabel: string; left: number; total: number; meetingLabel?: string }) {
  const kind = k.startsWith('overdue-') ? 'overdue' : k
  switch (kind) {
    case 'done':
      return { title: `${o.group} trials are done`, body: `Selection due ${o.dueLabel}. Families told they’ll hear on ${o.decisionLabel}.` }
    case 'meeting-set':
      return { title: `Set the coaches’ selection meeting for ${o.group}`, body: `Selection is due ${o.dueLabel}.` }
    case 'meeting-eve':
      return { title: `Coaches’ selection meeting for ${o.group} tomorrow`, body: o.meetingLabel ?? '' }
    case 'due-2':
      return { title: `${o.group} selection due in 2 days`, body: `${o.left} of ${o.total} trialists still need an outcome.` }
    case 'due-0':
      return { title: `${o.group} selection due tonight`, body: `${o.left} still need an outcome.` }
    case 'overdue':
      return { title: `Overdue: ${o.group} selection was due ${o.dueLabel}`, body: `${o.left} of ${o.total} trialists still need an outcome.` }
    default:
      return { title: `Families were told they’d hear today — ${o.group} outcomes haven’t gone out`, body: `${o.left} trialists still need an outcome.` }
  }
}

/** Email B follow-ups: one reminder 5 days after the email, then "No response" 5 days after that. */
export function interestStep(o: { sentAt: string; reminderAt?: string | null; response?: string | null; now: Date }): 'remind' | 'no-response' | null {
  if (o.response) return null
  const since = (iso: string) => o.now.getTime() - new Date(iso).getTime()
  if (!o.reminderAt) return since(o.sentAt) >= 5 * DAY ? 'remind' : null
  return since(o.reminderAt) >= 5 * DAY ? 'no-response' : null
}

/** Fill {{merge_fields}}; unknown ones are left visible. */
export const merge = (t: string, vars: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (k in vars ? vars[k] : m))

/** The sentence added to Successful outcome emails when a program booklet is attached (editable in Trial settings). */
export const DEFAULT_BOOKLET_NOTE = 'We’ve attached our program booklet — it explains how the season, training and our player pathway work. Have a read before you complete registration.'

export const DEFAULT_POST_TRIAL = {
  attendedSubject: 'Thanks for coming to Rowville Eagles trials',
  attendedBody:
    'Hi {{parent_first_name}},\n\nThanks for bringing {{player_names}} along to the {{group_name}} Rowville Eagles trials. It was great to see everyone out there giving it their best.\n\n**What happens next**\n1. All of our coaches meet to talk through every player who trialled and decide on squads.\n2. Every family will hear from us on **{{decision_date}}** with the outcome.\n3. If {{player_names}} is offered a spot, that email will include a link to accept and pay registration in the portal. Once teams are finalised, you’ll get an email introducing your coach.\n\nAll families hear back on the same day, so please don’t worry if you don’t hear from us before then.\n\nAny questions in the meantime, just reply to this email or call/text {{club_phone}}.\n\nThanks again,\nJordan, Lachlan and the Foundation Football team',
  missedSubject: 'We missed you at Rowville Eagles trials',
  missedBody:
    'Hi {{parent_first_name}},\n\nWe noticed {{player_names}} wasn’t able to make it to the {{group_name}} Rowville Eagles trials. No problem at all — we’d just like to know if you’re still interested in joining.\n\n{{buttons}}\n\nIf something came up or you have any questions, just reply to this email or call/text {{club_phone}}.\n\nHope to see you soon,\nJordan, Lachlan and the Foundation Football team',
  missedReminderSubject: 'Still keen to join the Rowville Eagles?',
  missedReminderFirstLine: 'Just checking in — we’d love to know if {{player_names}} is still keen to join the Rowville Eagles.',
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Template text → email HTML: blank line = paragraph, **bold**, numbered lines kept, {{buttons}} replaced. */
export function bodyHtml(text: string, buttons = '') {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p === '{{buttons}}' ? buttons : `<p style="margin:0 0 14px">${escHtml(p).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</p>`))
    .join('')
}

/** The reminder version of Email B: same body, first line after the greeting changed. */
export function reminderBody(body: string, firstLine: string) {
  const parts = body.split(/\n\s*\n/)
  if (parts.length < 2) return body
  parts[1] = firstLine
  return parts.join('\n\n')
}

export const NOT_INTERESTED_REASONS = ['Playing at another club', 'Trial times didn’t suit', 'Too far away', 'Cost', 'Changed our mind about football', 'Other'] as const
