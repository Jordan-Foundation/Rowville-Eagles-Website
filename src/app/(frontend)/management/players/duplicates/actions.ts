'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'

const PATH = '/management/players/duplicates'

/** "Not the same child": these records stop being combined in invite lists. */
export async function notSameChild(fd: FormData) {
  if (!(await managementOrNull())) redirect(`${PATH}?error=${encodeURIComponent('Management only.')}`)
  const ids = fd.getAll('id').map(Number).filter(Boolean)
  if (ids.length < 2) redirect(PATH)
  const { markDistinct } = await import('@/players/duplicate-service')
  await markDistinct(await payload(), ids)
  revalidatePath('/management', 'layout')
  redirect(`${PATH}?done=${encodeURIComponent(`${String(fd.get('name') ?? 'Those records')} will be listed separately from now on.`)}`)
}
