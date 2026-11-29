'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { financeOrNull } from '@/finance/access'
import { managePlan, PlanError } from '@/finance/assist/plans'

/** Finance → Payment plans: pause, resume, move the schedule, cancel, mark a payment paid (admins). */
export async function planAction(fd: FormData) {
  const id = Number(fd.get('plan'))
  const back = `/management/finance/plans/${id}`
  const me = await financeOrNull()
  if (!me) redirect('/no-access?area=finance')
  const op = String(fd.get('op') ?? '') as 'pause' | 'resume' | 'cancel' | 'shift' | 'mark-paid'
  if (!['pause', 'resume', 'cancel', 'shift', 'mark-paid'].includes(op)) redirect(`${back}?error=${encodeURIComponent('Unknown action.')}`)
  if (op === 'cancel' && fd.get('confirm') !== 'on') redirect(`${back}?error=${encodeURIComponent('Tick the box to confirm cancelling the plan.')}`)
  let msg = ''
  try {
    await managePlan(await payload(), id, op, { days: Number(fd.get('days')), n: Number(fd.get('n')), by: me! })
    msg = { pause: 'Plan paused — no payments will be taken until you resume it.', resume: 'Plan resumed.', cancel: 'Plan cancelled — no more payments will be taken.', shift: 'Payments moved.', 'mark-paid': 'Payment marked as paid.' }[op]
  } catch (e) {
    if (e && typeof e === 'object' && 'digest' in e) throw e
    redirect(`${back}?error=${encodeURIComponent(e instanceof PlanError ? e.message : 'Something went wrong — please try again.')}`)
  }
  revalidatePath('/management/finance/plans')
  redirect(`${back}?done=${encodeURIComponent(msg)}`)
}
