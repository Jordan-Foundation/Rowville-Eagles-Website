'use server'

import { redirect } from 'next/navigation'
import { payload } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { rateLimit } from '@/lib/form-guard'
import { pickPage, placeYearPick } from '@/academy/terms/year-flow'

export type PickState = { error?: string }

/** Full year: the family picks their day(s) for a later term. Checked again on the server. */
export async function pickDays(_prev: PickState, fd: FormData): Promise<PickState> {
  const user = await currentUser()
  if (!user) return { error: 'Please log in again.' }
  const p = await payload()
  const limited = await rateLimit(p, 'year-pick', { perIp: 30 })
  if (limited) return { error: limited }
  const id = Number(fd.get('reg'))
  const data = await pickPage(p, id, user.id)
  if (!data || data.state !== 'open') return { error: 'This choice has closed — check your email for their training day.' }
  const ids = String(fd.get('choice') ?? '').split('+').map(Number).filter(Boolean)
  if (!data.choices.some((c) => c.ids.join('+') === ids.join('+'))) return { error: 'Please choose an option.' }
  const r = await placeYearPick(p, data.rows, ids, { by: 'family' })
  if ('error' in r) return { error: r.error }
  redirect(`/account/academy/pick/${id}?done=1`)
}
