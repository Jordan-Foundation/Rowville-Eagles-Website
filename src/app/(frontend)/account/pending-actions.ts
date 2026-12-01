'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { readPendingAnswers } from '@/components/forms/PendingPlayerFields'

/** Account page: the family adds the details their imported players were missing; the players are saved then. */
export async function completeDetailsAction(fd: FormData) {
  const user = await currentUser()
  if (!user) redirect('/login?next=/account')
  const { completePendingPlayers, PendingError } = await import('@/imports/run')
  let msg = ''
  try {
    const r = await completePendingPlayers(await payload(), user.id, readPendingAnswers(fd))
    msg = `details=${r.saved}`
  } catch (e) {
    msg = `detailsError=${encodeURIComponent(e instanceof PendingError ? e.message : 'Something went wrong — please try again.')}`
  }
  revalidatePath('/account')
  redirect(`/account?${msg}`)
}
