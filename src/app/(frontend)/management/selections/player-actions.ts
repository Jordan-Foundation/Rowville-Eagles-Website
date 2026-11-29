'use server'

import { revalidatePath } from 'next/cache'
import { payload } from '@/lib/payload'
import { managementOrNull } from '@/lib/management'
import { loadPlayerCard, type PlayerCard } from '@/selections/player-card'
import { SelectionError, markOutcome, type Outcome } from '@/selections/v2'

/** The player drawer on the selection boards (Management only). */

export async function playerCardAction(id: number): Promise<{ card?: PlayerCard; error?: string }> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  try {
    // Management sees everything. (Coaches can't open selection; if they ever can, contact details follow Trial settings.)
    return { card: await loadPlayerCard(await payload(), id, { showContacts: true }) }
  } catch {
    return { error: 'Couldn’t load this player — please try again.' }
  }
}

export async function addNoteAction(id: number, note: string, rating: string | null): Promise<{ ok?: boolean; error?: string }> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  const text = note.trim().slice(0, 1000)
  if (!text) return { error: 'Write a note first.' }
  await (await payload()).create({ collection: 'trial-notes', overrideAccess: true, data: { entry: id, author: me.id, note: text, rating: rating && ['1', '2', '3'].includes(rating) ? (rating as '1' | '2' | '3') : undefined } })
  return { ok: true }
}

export async function setOutcomeAction(id: number, outcome: Outcome): Promise<{ ok?: boolean; error?: string }> {
  const me = await managementOrNull()
  if (!me) return { error: 'Management only.' }
  if (!['successful', 'unsuccessful', 'another', 'clear'].includes(outcome)) return { error: 'Choose an outcome.' }
  try {
    const r = await markOutcome(await payload(), { ids: [id], outcome, by: me })
    if (!r.changed) return { error: 'This player’s outcome has already been sent, so it can’t be changed here.' }
    revalidatePath('/management/selections', 'layout')
    return { ok: true }
  } catch (e) {
    return { error: e instanceof SelectionError ? e.message : 'Something went wrong — please try again.' }
  }
}
