'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { directorOrNull } from '@/finance/assist/access'
import { decide, ScholarshipError } from '@/finance/assist/scholarships'

/** Directors only: decide an application, keep private notes, and edit the fund and decision emails. */
export async function decisionAction(fd: FormData) {
  const id = Number(fd.get('application'))
  const back = `/management/finance/scholarships/${id}`
  const me = await directorOrNull()
  if (!me) redirect('/no-access?area=finance')
  const op = String(fd.get('op') ?? '')
  const p = await payload()
  let msg = ''
  try {
    if (op === 'notes') {
      await p.update({ collection: 'scholarship-applications', id, overrideAccess: true, data: { privateNotes: String(fd.get('privateNotes') ?? '').slice(0, 4000) } })
      msg = 'Notes saved.'
    } else if (op === 'full' || op === 'partial' || op === 'declined') {
      if (fd.get('confirm') !== 'on') throw new ScholarshipError('Tick the box to confirm — the family is emailed straight away.')
      const r = await decide(p, id, op, { amount: Number(fd.get('amount')), by: me! })
      msg = op === 'full' ? 'Approved in full — the registration is paid and the family has been emailed.' : op === 'partial' ? `Approved — the club covers $${r.covered.toFixed(2)}; the family has been emailed about the remaining $${r.remaining.toFixed(2)}.` : 'Declined — the family has been emailed kindly, with the payment plan option.'
    } else throw new ScholarshipError('Unknown action.')
  } catch (e) {
    if (e && typeof e === 'object' && 'digest' in e) throw e
    redirect(`${back}?error=${encodeURIComponent(e instanceof ScholarshipError ? e.message : 'Something went wrong — please try again.')}`)
  }
  revalidatePath('/management/finance/scholarships', 'layout')
  redirect(`${back}?done=${encodeURIComponent(msg)}`)
}

export async function scholarshipSettingsAction(fd: FormData) {
  const me = await directorOrNull()
  if (!me) redirect('/no-access?area=finance')
  const s = (k: string, max: number) => String(fd.get(k) ?? '').slice(0, max)
  const fund = fd.get('fund') === '' ? null : Math.max(0, Number(fd.get('fund')) || 0)
  await (await payload()).updateGlobal({ slug: 'scholarship-settings', overrideAccess: true, data: { fund, fullSubject: s('fullSubject', 200), fullBody: s('fullBody', 4000), partialSubject: s('partialSubject', 200), partialBody: s('partialBody', 4000), declinedSubject: s('declinedSubject', 200), declinedBody: s('declinedBody', 4000) } })
  revalidatePath('/management/finance/scholarships')
  redirect(`/management/finance/scholarships?done=${encodeURIComponent('Saved.')}`)
}
