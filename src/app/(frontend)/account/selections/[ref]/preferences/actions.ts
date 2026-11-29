'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { entryForFamily } from '@/selections/prefs'
import { prefsEditable, readPrefs } from '@/selections/flow'
import type { Squad } from '@/payload-types'

/** Save the family's training nights / game day preferences (until the team is finalised). */
export async function savePrefsAction(fd: FormData) {
  const ref = String(fd.get('ref') ?? '')
  const token = String(fd.get('t') ?? '') || null
  const path = `/account/selections/${encodeURIComponent(ref)}/preferences`
  const back = (q: string) => `${path}?${token ? `t=${encodeURIComponent(token)}&` : ''}${q}`
  const user = await currentUser()
  const p = await payload()
  const e = await entryForFamily(p, ref, user?.id ?? null, token)
  if (!e) redirect(user ? '/account' : `/login?next=${encodeURIComponent(path)}`)
  if (!prefsEditable(e.squad && typeof e.squad === 'object' ? (e.squad as Squad) : null)) redirect(back(`error=${encodeURIComponent('Teams are finalised, so preferences can’t be changed now. Please contact the club.')}`))
  const prefs = readPrefs((k) => fd.get(k))
  if (!prefs) redirect(back(`error=${encodeURIComponent('Please answer both questions.')}`))
  await p.update({ collection: 'selection-entries', id: e.id, overrideAccess: true, context: { skipOffer: true }, data: { prefs: { ...prefs, answeredAt: new Date().toISOString(), remindedAt: e.prefs?.remindedAt ?? null } } })
  revalidatePath('/account')
  redirect(back('saved=1'))
}
