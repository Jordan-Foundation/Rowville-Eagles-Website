'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import * as setup from '@/academy/terms/term-setup-service'
import { AnnounceError, runAnnouncements, saveTermAnnouncement, type AnnounceWhen } from '@/academy/announcements'

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const n = (fd: FormData, k: string) => Number(fd.get(k))

/** Run one change, then back to the term's page at the step that changed, with a message. */
async function run(fd: FormData, step: string, fn: (p: Awaited<ReturnType<typeof payload>>, userId: number) => Promise<string>) {
  const term = n(fd, 'term')
  const back = (kind: 'done' | 'error', msg: string): never => redirect(`/management/guide?term=${term}&${kind}=${encodeURIComponent(msg)}#${step}`)
  const user = await managementOrNull()
  if (!user) back('error', 'Management only.')
  let msg = ''
  try {
    msg = await fn(await payload(), user!.id)
  } catch (e) {
    if (e instanceof setup.SetupError || e instanceof AnnounceError) back('error', e.message)
    // Payload validation messages (e.g. a year of birth in two groups) are written for people
    if (e instanceof Error && (e as { status?: number }).status === 400) back('error', e.message)
    throw e
  }
  revalidatePath('/management/guide')
  back('done', msg)
}

export async function saveDatesAction(fd: FormData) {
  await run(fd, 'dates', async (p) => {
    await setup.saveDates(p, n(fd, 'term'), { start: s(fd, 'start'), end: s(fd, 'end'), deadline: s(fd, 'deadline'), deadlineTime: s(fd, 'deadlineTime') })
    return 'Dates saved.'
  })
}

export async function addNoSessionAction(fd: FormData) {
  await run(fd, 'dates', async (p) => {
    const dates = fd.getAll('date').map(String)
    const reasons = fd.getAll('reason').map(String)
    const added = await setup.addNoSessionDates(p, n(fd, 'program'), dates.map((date, i) => ({ date, reason: reasons[i] })))
    return `${added} no-session date${added === 1 ? '' : 's'} added — session counts and prices leave ${added === 1 ? 'it' : 'them'} out.`
  })
}

export async function removeNoSessionAction(fd: FormData) {
  await run(fd, 'dates', async (p) => {
    await setup.removeNoSessionDate(p, n(fd, 'program'), s(fd, 'date'))
    return 'No-session date removed.'
  })
}

export async function createProgramAction(fd: FormData) {
  await run(fd, 'groups', async (p) => {
    await setup.createTermProgram(p, n(fd, 'term'))
    return 'Term program created (a draft — families can’t see it yet).'
  })
}

export async function switchPricingAction(fd: FormData) {
  await run(fd, 'groups', async (p) => {
    if (s(fd, 'confirm') !== 'on') throw new setup.SetupError('Tick the box to confirm.')
    await setup.switchToAgeGroups(p, n(fd, 'program'))
    return 'Switched to age-group pricing. Add the age groups and prices below.'
  })
}

export async function saveGroupsAction(fd: FormData) {
  await run(fd, 'groups', async (p) => {
    const keys = fd.getAll('key').map(String)
    const labels = fd.getAll('label').map(String)
    const years = fd.getAll('years').map(String)
    const p1 = fd.getAll('price1').map(String)
    const p2 = fd.getAll('price2').map(String)
    const removed = new Set(fd.getAll('remove').map(String))
    const rows = labels.map((label, i) => ({ key: keys[i] || undefined, label, years: years[i] ?? '', price1: p1[i] ?? '', price2: p2[i] ?? '', remove: removed.has(String(i)) }))
    await setup.saveGroups(p, n(fd, 'program'), rows, s(fd, 'perWeek') === '1' ? '1' : '1-2')
    return 'Age groups and prices saved. New prices apply to new bookings.'
  })
}

export async function copyAction(fd: FormData) {
  await run(fd, 'groups', async (p) => {
    const r = await setup.copyFromTerm(p, n(fd, 'program'), n(fd, 'source'))
    if (!r.groupsCopied && !r.timesCopied) return 'Nothing to copy — every age group already has training times.'
    return [r.groupsCopied ? `${r.groupsCopied} age group${r.groupsCopied === 1 ? '' : 's'} copied` : '', r.timesCopied ? `${r.timesCopied} training time${r.timesCopied === 1 ? '' : 's'} copied` : ''].filter(Boolean).join(' and ') + '. Check them below.'
  })
}

const slotInput = (fd: FormData) => ({ ageGroup: s(fd, 'ageGroup'), weekday: s(fd, 'weekday'), start: s(fd, 'start'), end: s(fd, 'end'), capacity: s(fd, 'capacity') })

export async function addSlotAction(fd: FormData) {
  await run(fd, 'times', async (p) => {
    await setup.addSlot(p, n(fd, 'program'), slotInput(fd))
    return 'Training time added.'
  })
}

export async function updateSlotAction(fd: FormData) {
  await run(fd, 'times', async (p) => {
    await setup.updateSlot(p, n(fd, 'slot'), slotInput(fd))
    return 'Training time saved. Families already booked on it are told about any change.'
  })
}

export async function removeSlotAction(fd: FormData) {
  await run(fd, 'times', async (p) => ((await setup.removeSlot(p, n(fd, 'slot'))) === 'stopped' ? 'Families are booked on that time, so it stays for them but takes no new bookings.' : 'Training time removed.'))
}

export async function reopenSlotAction(fd: FormData) {
  await run(fd, 'times', async (p) => {
    await setup.reopenSlot(p, n(fd, 'slot'))
    return 'That time is taking bookings again.'
  })
}

export async function saveOpeningAction(fd: FormData) {
  await run(fd, 'open', async (p) => {
    const auto = s(fd, 'auto') === 'on'
    await setup.saveOpening(p, n(fd, 'program'), { date: s(fd, 'date'), time: s(fd, 'time'), auto })
    return auto ? 'Saved — bookings open by themselves at that time.' : 'Saved — bookings won’t open until you open them.'
  })
}

export async function openNowAction(fd: FormData) {
  await run(fd, 'open', async (p) => {
    const open = s(fd, 'open') === 'on'
    await setup.setOpen(p, n(fd, 'program'), open)
    // Opening makes the announcement due: send it now rather than at the next scheduled check
    if (open) after(async () => { await runAnnouncements(p).catch((e) => p.logger.error({ err: e, msg: 'Announcements failed' })) })
    return open ? 'Bookings are open. Families can book at /academy/book.' : 'Bookings closed (back to draft — families can’t book).'
  })
}

export async function saveAnnouncementAction(fd: FormData) {
  await run(fd, 'announce', async (p, userId) => {
    const when = (['auto', 'approve', 'none'].includes(s(fd, 'when')) ? s(fd, 'when') : 'approve') as AnnounceWhen
    const a = await saveTermAnnouncement(p, n(fd, 'program'), { subject: s(fd, 'subject'), message: s(fd, 'message'), smsText: s(fd, 'smsText'), when }, userId)
    if (a.status === 'scheduled' && a.scheduledFor) after(async () => { await runAnnouncements(p).catch((e) => p.logger.error({ err: e, msg: 'Announcements failed' })) })
    revalidatePath('/management/announcements')
    return when === 'none' ? 'No announcement will be sent for this term.' : when === 'auto' ? (a.scheduledFor ? 'Saved — sending to families now.' : 'Saved — it goes to families when bookings open.') : 'Saved — it waits for your approval on the Announcements page.'
  })
}
