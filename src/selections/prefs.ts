import type { Payload } from 'payload'
import type { SelectionEntry, Squad } from '@/payload-types'
import { prefsEditable, prefsReminderDue, SURVEY_WORDING } from './flow'
import { sendEmail } from '../lib/email'
import { emailLayout, esc } from '../lib/email-templates'
import { siteUrl } from '../lib/payments'
import { sendSms } from '../lib/sms'
import { localHour } from '../lib/follow-up-rules'

/**
 * The training nights / game day survey after an Eagles registration is paid. Families can change their answers
 * until their team is finalised; until they answer it shows as a task on their homepage.
 */
const q = { overrideAccess: true } as const

export const surveyHref = (ref: string, token?: string | null) => `/account/selections/${encodeURIComponent(ref)}/preferences${token ? `?t=${encodeURIComponent(token)}` : ''}`

/** Paid Eagles registrations on this account still waiting for an answer (and whose team isn't finalised). */
export async function pendingSurveys(p: Payload, accountId: number) {
  const { docs } = await p.find({ collection: 'selection-entries', where: { account: { equals: accountId }, kind: { equals: 'rowville' }, status: { equals: 'registered' }, 'prefs.answeredAt': { exists: false } }, limit: 20, depth: 1, ...q, pagination: false })
  return docs.filter((e) => prefsEditable(e.squad && typeof e.squad === 'object' ? (e.squad as Squad) : null)).map((e) => ({ ref: e.reference!, name: e.player.firstName, participant: typeof e.participant === 'object' ? e.participant?.id : e.participant }))
}

/** The survey for a player who has just paid (by player). */
export async function pendingSurveyFor(p: Payload, accountId: number, participantId: number) {
  return (await pendingSurveys(p, accountId)).find((s) => s.participant === participantId) ?? null
}

/** The entry if this family may see it: their own login, or the private link from the offer (same token as the pay link). */
export async function entryForFamily(p: Payload, ref: string, accountId: number | null, token?: string | null): Promise<SelectionEntry | null> {
  const { docs } = await p.find({ collection: 'selection-entries', where: { reference: { equals: ref } }, limit: 1, depth: 1, showHiddenFields: true, ...q })
  const e = docs[0]
  if (!e) return null
  const own = accountId !== null && (typeof e.account === 'object' ? e.account?.id : e.account) === accountId
  const link = Boolean(token && e.token && token === e.token)
  return own || link ? e : null
}

/**
 * Hourly: one reminder (email + text) to families who paid an Eagles registration 2+ days ago and still haven't told us
 * their training nights / game day, while teams aren't finalised. The link opens the questions without logging in.
 */
export async function sendPrefsReminders(p: Payload, now = new Date()) {
  const { docs } = await p.find({ collection: 'selection-entries', where: { kind: { equals: 'rowville' }, status: { equals: 'registered' }, 'prefs.answeredAt': { exists: false }, 'prefs.remindedAt': { exists: false } }, limit: 500, depth: 1, showHiddenFields: true, pagination: false, ...q })
  const hour = localHour(now)
  let sent = 0
  for (const e of docs) {
    const squad = e.squad && typeof e.squad === 'object' ? (e.squad as Squad) : null
    if (!prefsReminderDue(e, { finalised: !prefsEditable(squad), now, localHour: hour })) continue
    if (!e.token && !e.account) continue
    // Claim it first so two runs can't both send
    const claimed = await p.update({ collection: 'selection-entries', where: { id: { equals: e.id }, 'prefs.remindedAt': { exists: false } }, data: { prefs: { remindedAt: now.toISOString() } }, context: { skipOffer: true }, ...q })
    if (!claimed.docs.length) continue
    const url = `${siteUrl()}${surveyHref(e.reference!, e.token)}`
    const player = e.player.firstName
    const accountId = typeof e.account === 'object' ? e.account?.id : e.account
    const user = accountId ? await p.findByID({ collection: 'users', id: accountId, depth: 0, disableErrors: true, ...q }) : null
    const html = emailLayout('club', [
      {
        heading: `${player}’s training nights & game day`,
        intro: `Hi ${esc(e.contact.firstName)}, thanks for registering ${esc(player)} with the Eagles. We haven’t had your preferred training nights and game day yet — it only takes a few seconds and helps us as we put teams together.`,
        cta: { label: 'Tell us your preferences', href: url },
        after: `${esc(SURVEY_WORDING)}<br><br>Happy with any night or day? Just choose “No preference – happy with either”.`,
      },
    ])
    await sendEmail(p, { to: e.contact.email, subject: `Quick question: ${player}’s training nights & game day`, html, sender: 'club', userId: user?.id }).catch((err) => p.logger.error({ err, msg: `Preferences reminder email ${e.reference} failed` }))
    await sendSms(p, { to: e.contact.phone, kind: 'reminder', optedOut: user?.smsOptOut, userId: user?.id, body: `Rowville Eagles: quick question - which training nights & game day suit ${player}? Choose "No preference" if you're happy with either: ${url}` }).catch((err) => p.logger.error({ err, msg: `Preferences reminder text ${e.reference} failed` }))
    sent++
  }
  return { sent }
}
