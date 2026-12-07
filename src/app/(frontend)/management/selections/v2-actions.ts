'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { getAgeRules } from '@/lib/age-rules'
import { localToUtc } from '@/lib/time'
import { SelectionError, assignAllUnassigned, deleteSquad, finaliseSquad, markOutcome, moveAgeGroup, placePlayer, saveSquad, saveWelcome, sendTeamEmail, setAttendance, unlockSquad, type Outcome } from '@/selections/v2'
import type { PositionGroup } from '@/selections/flow'

/** Selections (Management only). Form actions redirect back with ?done= / ?error=; board actions return a result. */

const safeBack = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '')
  return s.startsWith('/management/selections') ? s : '/management/selections/trialists'
}
const go = (back: string, kind: 'done' | 'error', msg: string): never => {
  const u = new URL(back, 'http://x')
  u.searchParams.delete('done')
  u.searchParams.delete('error')
  u.searchParams.set(kind, msg)
  redirect(`${u.pathname}${u.search}`)
}
const msgOf = (e: unknown) => (e instanceof SelectionError ? e.message : 'Something went wrong — please try again.')
const refresh = () => revalidatePath('/management/selections', 'layout')

/** Trialist page: one row's button ("<id>:<outcome>") or the bulk buttons with ticked players. */
export async function trialistAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const p = await payload()
  const one = String(fd.get('one') ?? '')
  const invite = String(fd.get('invite') ?? '')
  let msg = ''
  try {
    if (invite) {
      // "Invite to next trial": a single player (invite=<id>) or the ticked players (invite=bulk)
      const ids = invite === 'bulk' ? fd.getAll('ids').map(Number).filter(Boolean) : [Number(invite)]
      const session = Number(fd.get(invite === 'bulk' ? 'session' : `session-${invite}`))
      if (!ids.length) go(back, 'error', 'Tick at least one player.')
      if (!session) go(back, 'error', 'Choose a trial to invite them to.')
      const { queueOrSendInvite } = await import('@/selections/trial-group-service')
      let sentNow = 0
      const held: string[] = []
      for (const id of ids) {
        const r = await queueOrSendInvite(p, id, session, me!)
        if (r.queued) held.push(`${r.group} (${r.when})`)
        else sentNow++
      }
      msg = [sentNow && `Invite sent to ${sentNow} famil${sentNow === 1 ? 'y' : 'ies'}.`, held.length && `${held.length} held for their group’s decision date: ${[...new Set(held)].join(', ')}.`].filter(Boolean).join(' ')
    } else {
      const [idPart, outPart] = one ? one.split(':') : [null, String(fd.get('outcome') ?? '')]
      const ids = idPart ? [Number(idPart)] : fd.getAll('ids').map(Number).filter(Boolean)
      const outcome = outPart as Outcome
      if (!['successful', 'unsuccessful', 'another', 'clear'].includes(outcome)) go(back, 'error', 'Choose an outcome.')
      if (!ids.length) go(back, 'error', 'Tick at least one player.')
      const r = await markOutcome(p, { ids, outcome, by: me! })
      const word = { successful: 'successful — on the Selected page', unsuccessful: 'unsuccessful', another: 'needing another trial', clear: 'back to trialist' }[outcome]
      msg = `${r.changed} marked ${word}.${outcome === 'successful' || outcome === 'unsuccessful' ? ' Nothing has been sent — use “Send outcome emails” when you’re ready.' : ''}${r.skipped ? ` ${r.skipped} skipped (outcome already sent).` : ''}`
    }
  } catch (e) {
    if (e && typeof e === 'object' && 'digest' in e) throw e
    go(back, 'error', msgOf(e))
  }
  refresh()
  go(back, 'done', msg)
}

/** Attendance tick list (on the day, on a phone). */
export async function attendanceAction(inviteId: number, attended: boolean): Promise<{ ok?: boolean; error?: string }> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  try {
    // The selections pages always load fresh, so no page refresh is needed (keeps each tap quick)
    await setAttendance(await payload(), inviteId, attended, me)
    return { ok: true }
  } catch (e) {
    return { error: msgOf(e) }
  }
}

/** Create a trial session (program, age groups, date, start/end, venue). Opening it for bookings emails waiting families. */
export async function trialSessionAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const s = (k: string) => String(fd.get(k) ?? '').trim()
  const date = s('date')
  const start = s('start')
  const end = s('end')
  const years = fd.getAll('years').map(Number).filter((y) => y > 1900)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start)) go(back, 'error', 'Enter the date and start time.')
  if (!years.length) go(back, 'error', 'Tick at least one age group.')
  const startAt = localToUtc(date, start)
  const minutes = /^\d{2}:\d{2}$/.test(end) ? Math.round((localToUtc(date, end).getTime() - startAt.getTime()) / 60000) : 60
  if (minutes <= 0) go(back, 'error', 'The end time must be after the start time.')
  const created = await (await payload()).create({
    collection: 'trial-sessions',
    overrideAccess: true,
    data: {
      title: s('title') || `Trial — ${years.sort().map((y) => `${y}s`).join(', ')}`,
      program: s('program') === 'rfa' ? 'rfa' : 'eagles',
      start: startAt.toISOString(),
      durationMinutes: minutes,
      birthYears: years,
      location: s('location') || undefined,
      whatToBring: s('whatToBring') || undefined,
      status: fd.get('publish') === 'on' ? 'published' : 'draft',
    },
  })
  // Trial group: an existing one, or a new one for this round
  const groupChoice = s('group')
  if (groupChoice) {
    const p = await payload()
    if (groupChoice === 'new') {
      const round = Number(s('round'))
      if (round) await p.create({ collection: 'trial-groups', overrideAccess: true, data: { round, name: s('newGroup') || created.title, sessions: [created.id] } })
    } else {
      const g = await p.findByID({ collection: 'trial-groups', id: Number(groupChoice), depth: 0, overrideAccess: true, disableErrors: true })
      if (g) await p.update({ collection: 'trial-groups', id: g.id, overrideAccess: true, data: { sessions: [...(g.sessions ?? []).map((x) => (typeof x === 'object' ? x.id : x)), created.id] } })
    }
  }
  refresh()
  go(back, 'done', fd.get('publish') === 'on' ? 'Trial added and opened for bookings — families waiting in those age groups have been told.' : 'Trial added. Invite players from the Trialists page.')
}

// ── Depth chart (client board) ───────────────────────────────────────────────

export type BoardResult = { ok?: boolean; error?: string; warning?: string | null }

export async function moveAgeAction(id: number, to: number): Promise<BoardResult> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  const p = await payload()
  try {
    const r = await moveAgeGroup(p, { id, to, by: me, rules: await getAgeRules(p) })
    return { ok: true, warning: r.warning }
  } catch (e) {
    return { error: msgOf(e) }
  }
}

export async function placeAction(id: number, squad: number | null, position?: PositionGroup | null, sortOrder?: number): Promise<BoardResult> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  try {
    await placePlayer(await payload(), { id, squad, position, sortOrder, by: me })
    return { ok: true }
  } catch (e) {
    return { error: msgOf(e) }
  }
}

/** Team admin on the Micro view: add / rename / coach / delete / assign all / finalise / unlock / send / welcome. */
export async function teamAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const p = await payload()
  const op = String(fd.get('op') ?? '')
  const id = Number(fd.get('squad')) || null
  let msg = ''
  try {
    if (op === 'save') {
      const coach = fd.has('coach') ? Number(fd.get('coach')) || null : undefined
      const girlsOnly = fd.has('girlsOnlyField') ? fd.get('girlsOnly') === 'on' : undefined
      const doc = await saveSquad(p, { round: Number(fd.get('round')), id, name: String(fd.get('name') ?? ''), ageGroup: Number(fd.get('ageGroup')), coach, girlsOnly, by: me! })
      msg = `${doc.name} saved.`
    } else if (op === 'delete' && id) {
      await deleteSquad(p, { id, by: me! })
      msg = 'Team deleted — its players are back in Unassigned.'
    } else if (op === 'assign-all' && id) {
      const r = await assignAllUnassigned(p, { squad: id, by: me! })
      msg = `${r.placed} player${r.placed === 1 ? '' : 's'} placed.`
    } else if (op === 'finalise' && id) {
      const s = await finaliseSquad(p, { id, by: me! })
      msg = `${s.name} is finalised. Check the team email below and send it.`
    } else if (op === 'unlock' && id) {
      await unlockSquad(p, { id, by: me! })
      msg = 'Team unlocked — you can move players again.'
    } else if (op === 'send' && id) {
      const r = await sendTeamEmail(p, { id, by: me! })
      msg = `Team email sent to ${r.sent} of ${r.families} famil${r.families === 1 ? 'y' : 'ies'}.`
    } else if (op === 'welcome' && id) {
      await saveWelcome(p, { squad: id, message: String(fd.get('message') ?? ''), by: me!, asManagement: true })
      msg = 'Welcome message saved.'
    } else go(back, 'error', 'Unknown action.')
  } catch (e) {
    if (e && typeof e === 'object' && 'digest' in e) throw e
    go(back, 'error', msgOf(e))
  }
  refresh()
  go(back, 'done', msg)
}

const reminderMsg = (r: { sent: number; skipped: number; sms: boolean }) =>
  r.sent
    ? `Payment reminder sent to ${r.sent} famil${r.sent === 1 ? 'y' : 'ies'} (${r.sms ? 'email + text' : 'email now; no text in quiet hours, 9pm–7am'}).${r.skipped ? ` ${r.skipped} skipped: already paid, reminded in the last day, or offer not sent.` : ''}`
    : 'No reminders sent: they’ve paid, were reminded in the last day, or their offer hasn’t been sent.'

/** Selected board: remind every unpaid player shown (one form, ids as hidden inputs). */
export async function remindAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const ids = fd.getAll('entry').map(Number).filter(Boolean)
  const { remindUnpaid } = await import('@/selections/payment')
  const r = await remindUnpaid(await payload(), ids, { by: me! })
  refresh()
  go(back, r.sent ? 'done' : 'error', reminderMsg(r))
}

/** Selected board: remind one player (from their card). */
export async function remindOneAction(id: number): Promise<{ ok?: string; error?: string }> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  const { remindUnpaid } = await import('@/selections/payment')
  const r = await remindUnpaid(await payload(), [id], { by: me })
  return r.sent ? { ok: reminderMsg(r) } : { error: reminderMsg(r) }
}

/** "Send outcome emails" — only after the summary has been checked and confirmed. */
export async function sendOutcomesAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  if (fd.get('confirm') !== 'on') go(back, 'error', 'Tick the box to confirm the emails are ready to send.')
  const p = await payload()
  const { sendQueued } = await import('@/selections/service')
  const { notInGroups } = await import('@/selections/trial-group-service')
  const res = await sendQueued(p, Number(fd.get('round')), me!, await getAgeRules(p), await notInGroups(p, Number(fd.get('round'))))
  sentMessage(back, res)
}

type SendResult = { ok: false; error: string } | { ok: true; selected: number; successful: number; unsuccessful: number; emailed: number; failed: string[] }
function sentMessage(back: string, res: SendResult): never {
  if (!res.ok) go(back, 'error', res.error)
  const r = res as Extract<SendResult, { ok: true }>
  const parts = [r.selected && `${r.selected} selected`, r.successful && `${r.successful} successful`, r.unsuccessful && `${r.unsuccessful} unsuccessful`].filter(Boolean).join(', ')
  refresh()
  return go(back, r.failed.length ? 'error' : 'done', `Sent: ${parts || 'nothing'} · ${r.emailed} email${r.emailed === 1 ? '' : 's'}.${r.failed.length ? ` Couldn’t send to: ${r.failed.join(', ')} — they’re still waiting here.` : ''}`)
}

/** Send outcome emails: one player ("id:<entry>") or one age group ("age:<birth year>") — the button asks to confirm first. */
export async function sendSomeOutcomesAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const p = await payload()
  const roundId = Number(fd.get('round'))
  const [kind, raw] = String(fd.get('send') ?? '').split(':')
  const val = Number(raw)
  const { loadRound, sendQueued } = await import('@/selections/service')
  const { notInGroups } = await import('@/selections/trial-group-service')
  const { playingYear } = await import('@/selections/board')
  const data = await loadRound(p, roundId)
  if (!data || !val || !['id', 'age'].includes(kind)) go(back, 'error', 'Please try again.')
  // Players in a trial group hear on their group's decision date, not from here
  const free = new Set(await notInGroups(p, roundId))
  const ids = data!.entries.filter((e) => e.outcomeQueued && free.has(e.id) && (kind === 'id' ? e.id === val : playingYear(e) === val)).map((e) => e.id)
  if (!ids.length) go(back, 'error', 'Nothing waiting to send there — it may have been sent already.')
  sentMessage(back, await sendQueued(p, roundId, me!, await getAgeRules(p), ids))
}

/** Save the round's outcome email templates. */
export async function templatesAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const s = (k: string, max: number) => String(fd.get(k) ?? '').slice(0, max)
  const kinds = ['selected', 'successful', 'unsuccessful'] as const
  const templates = Object.fromEntries(kinds.flatMap((k) => [[`${k}Subject`, s(`${k}Subject`, 200)], [`${k}Body`, s(`${k}Body`, 4000)], [`${k}Sms`, s(`${k}Sms`, 320)]]))
  await (await payload()).update({ collection: 'selection-rounds', id: Number(fd.get('round')), overrideAccess: true, data: { templates } })
  refresh()
  go(back, 'done', 'Email templates saved.')
}
