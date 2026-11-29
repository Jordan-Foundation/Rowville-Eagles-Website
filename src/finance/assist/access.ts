import { redirect } from 'next/navigation'
import type { User } from '@/payload-types'
import { currentUser } from '../../lib/auth'
import { isDirectorUser } from './collections'

/** Scholarships are for directors only (users with "Can see scholarships" ticked by an admin). */
export async function requireDirector(next = '/management/finance/scholarships'): Promise<User> {
  const user = await currentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`)
  if (!isDirectorUser(user)) redirect('/no-access?area=finance')
  return user
}

export async function directorOrNull(): Promise<User | null> {
  const user = await currentUser()
  return isDirectorUser(user) ? user : null
}
