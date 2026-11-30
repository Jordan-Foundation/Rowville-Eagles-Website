'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { localToUtc } from '@/lib/time'
import { TrialGroupError, markGroupComplete, markSessionDone, releaseOutcomes, resendCorrect, sendPostTrial, setOutcomeHold, setPostTrialStatus } from '@/selections/trial-group-service'

/** Trial groups (Management only). Each action redirects back with ?done= / ?error=. */

const safeBack = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '')
  return s.startsWith('/management/selections') ? s : '/management/selections/groups'
}
const go = (back: string, kind: 'done' | 'error', msg: string): never => {
  const u = new URL(back, 'http://x')
  u.searchParams.delete('done')
  u.searchParams.delete('error')
  u.searchParams.set(kind, msg)
  redirect(`${u.pathname}${u.search}`)
}
const msgOf = (e: unknown) => (e instanceof TrialGroupError ? e.message : 'Something went wrong — please try again.')
const isRedirect = (e: unknown) => Boolean(e && typeof e === 'object' && 'digest' in e)

/** Create or edit a group: name + the trial nights in it. */
export async function saveGroupAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const name = String(fd.get('name') ?? '').trim().slice(0, 60)
  const sessions = fd.getAll('sessions').map(Number).filter(Boolean)
  const id = Number(fd.get('id')) || null
  if (!name) go(back, 'error', 'Give the group a name, e.g. U10 Boys.')
  if (!sessions.length) go(back, 'error', 'Tick at least one trial night.')
  const p = await payload()
  const doc = id
    ? await p.update({ collection: 'trial-groups', id, overrideAccess: true, data: { name, sessions } })
    : await p.create({ collection: 'trial-groups', overrideAccess: true, data: { name, sessions, round: Number(fd.get('round')) } })
  revalidatePath('/management/selections', 'layout')
  go(id ? back : `/management/selections/groups/${doc.id}`, 'done', `${name} saved.`)
}

/** Everything on a group's page. */
export async function groupAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const p = await payload()
  const id = Number(fd.get('group'))
  const op = String(fd.get('op') ?? '')
  let msg = ''
  try {
    if (op === 'complete') {
      await markGroupComplete(p, id, me!)
      msg = 'Trials marked complete — the after-trial emails are queued.'
    } else if (op === 'send-now') {
      const r = await sendPostTrial(p, id)
      msg = `After-trial emails sent to ${r.sent} famil${r.sent === 1 ? 'y' : 'ies'}.`
    } else if (op === 'hold') {
      await setPostTrialStatus(p, id, 'held')
      msg = 'After-trial emails held — nothing will go until you resume or press Send now.'
    } else if (op === 'resume') {
      await setPostTrialStatus(p, id, 'queued')
      msg = 'After-trial emails will go at the scheduled time.'
    } else if (op === 'resend') {
      const r = await resendCorrect(p, Number(fd.get('followup')))
      msg = r.sent ? 'Correct email sent.' : 'Nothing to send — the email already matches.'
    } else if (op === 'release') {
      const r = await releaseOutcomes(p, id, me!)
      msg = `Outcomes released — ${r.emailed} email${r.emailed === 1 ? '' : 's'} sent.${r.failed.length ? ` Couldn’t send to: ${r.failed.join(', ')}.` : ''}`
    } else if (op === 'hold-outcomes') {
      await setOutcomeHold(p, id, true)
      msg = 'Outcomes held — they won’t go on the decision date until you release them.'
    } else if (op === 'unhold-outcomes') {
      await setOutcomeHold(p, id, false)
      msg = 'Outcomes will go on the decision date once selection is complete.'
    } else if (op === 'meeting') {
      const date = String(fd.get('date') ?? '')
      const time = String(fd.get('time') ?? '') || '18:00'
      const at = /^\d{4}-\d{2}-\d{2}$/.test(date) ? localToUtc(date, time).toISOString() : null
      await p.update({ collection: 'trial-groups', id, overrideAccess: true, data: { meeting: { at, notes: String(fd.get('notes') ?? '').slice(0, 200) || null } } })
      msg = at ? 'Coaches’ meeting saved.' : 'Coaches’ meeting cleared.'
    } else if (op === 'recipients') {
      const ids = fd.getAll('recipients').map(Number).filter(Boolean)
      await p.update({ collection: 'trial-groups', id, overrideAccess: true, data: { reminderRecipients: ids } })
      msg = ids.length ? `Reminders go to ${ids.length} ${ids.length === 1 ? 'person' : 'people'}.` : 'Reminders go to all Management.'
    } else go(back, 'error', 'Unknown action.')
  } catch (e) {
    if (isRedirect(e)) throw e
    go(back, 'error', msgOf(e))
  }
  revalidatePath('/management/selections', 'layout')
  go(back, 'done', msg)
}

/** "Attendance done" on a night's tick list. */
export async function sessionDoneAction(sessionId: number, done: boolean): Promise<{ ok?: boolean; error?: string }> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  try {
    await markSessionDone(await payload(), sessionId, me, done)
    return { ok: true }
  } catch (e) {
    return { error: msgOf(e) }
  }
}

/** Trial settings (deadline rule, times, reminders, email templates). */
export async function settingsAction(fd: FormData) {
  const back = safeBack(fd.get('back'))
  const me = await managementOrNull()
  if (!me) go(back, 'error', 'Management only.')
  const n = (k: string, d: number, min: number, max: number) => Math.min(max, Math.max(min, Number(fd.get(k)) || d))
  const t = (k: string) => (/^\d{2}:\d{2}$/.test(String(fd.get(k) ?? '')) ? String(fd.get(k)) : undefined)
  const s = (k: string, max: number) => String(fd.get(k) ?? '').slice(0, max)
  await (await payload()).updateGlobal({
    slug: 'trial-settings',
    overrideAccess: true,
    data: {
      selectionDays: n('selectionDays', 7, 1, 28),
      emailHour: n('emailHour', 19, 0, 23),
      emailDelayHours: n('emailDelayHours', 2, 0, 24),
      outcomeTime: t('outcomeTime') ?? '09:00',
      reminderTime: t('reminderTime') ?? '09:00',
      xAfternoonTime: t('xAfternoonTime') ?? '15:00',
      remindersOff: ['done', 'meeting-set', 'meeting-eve', 'due-2', 'due-0', 'overdue', 'x-day'].filter((k) => fd.get(`on-${k}`) !== 'on') as never,
      coachesSeeContacts: fd.get('coachesSeeContacts') === 'on',
      ...(fd.has('booklet') ? { booklet: Number(fd.get('booklet')) || null, bookletNote: s('bookletNote', 600) } : {}),
      templates: {
        attendedSubject: s('attendedSubject', 200),
        attendedBody: s('attendedBody', 4000),
        missedSubject: s('missedSubject', 200),
        missedBody: s('missedBody', 4000),
        missedReminderSubject: s('missedReminderSubject', 200),
        missedReminderFirstLine: s('missedReminderFirstLine', 400),
      },
    },
  })
  // Groups still in progress follow the new deadline rule and outcome time straight away
  const p = await payload()
  const { docs } = await p.find({ collection: 'trial-groups', where: { 'outcomes.status': { not_equals: 'released' } }, limit: 200, depth: 0, overrideAccess: true, pagination: false })
  for (const g of docs) await p.update({ collection: 'trial-groups', id: g.id, overrideAccess: true, data: { name: g.name } })
  revalidatePath('/management/selections', 'layout')
  go(back, 'done', 'Trial settings saved.')
}
