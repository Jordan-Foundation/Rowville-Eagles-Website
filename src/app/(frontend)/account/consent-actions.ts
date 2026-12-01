'use server'

import { linkGuestRecords } from '@/lib/accounts'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { payload } from '@/lib/payload'
import { currentLogin as currentUser } from '@/lib/auth'
import { checkInvite, consumeInvite } from '@/lib/invites'
import { recordConsent, recordSignupConsent, updateMarketingPreferences } from '@/lib/consent'
import { CONSENT_WORDING } from '@/lib/consent-wording'
import { requestMeta } from '@/lib/request-meta'

export type ConsentFormState = { error?: string; saved?: boolean }

const MOBILE = /^(\+?61|0)4\d{8}$/

/** "Create your account" from an invite link: password + required service consent + marketing opt-outs. */
export async function createAccountFromInvite(_prev: ConsentFormState, fd: FormData): Promise<ConsentFormState> {
  const s = (k: string) => String(fd.get(k) ?? '').trim()
  const password = String(fd.get('password') ?? '')
  if (fd.get('serviceConsent') !== 'on') return { error: 'Please agree to receive service messages — we need these to manage your bookings and account.' }
  if (password.length < 8) return { error: 'Please choose a password of at least 8 characters.' }
  if (password !== String(fd.get('confirm') ?? '')) return { error: 'The passwords don’t match.' }
  if (!s('firstName') || !s('lastName')) return { error: 'Please add your first and last name.' }
  const mobile = s('mobile').replace(/\s+/g, '')
  if (mobile && !MOBILE.test(mobile)) return { error: 'Please enter an Australian mobile number, e.g. 0412 345 678.' }

  const p = await payload()
  const check = await checkInvite(p, s('invite'), 'create-account')
  if (!check.ok) {
    return { error: check.reason === 'expired' ? 'This link has expired — use “Forgot password” on the login page to get a new one.' : 'This link is no longer valid. If you already created your account, log in instead.' }
  }

  // Imported players with no date of birth / last name: the family adds them here
  const { pendingPlayersFor, checkPendingAnswer, completePendingPlayers } = await import('@/imports/run')
  const { readPendingAnswers } = await import('@/components/forms/PendingPlayerFields')
  const waiting = await pendingPlayersFor(p, check.userId)
  const answers = readPendingAnswers(fd)
  const today = new Date().toISOString().slice(0, 10)
  for (const x of waiting) {
    const a = answers.find((y) => y.key === x.key)
    const r = checkPendingAnswer({ dob: a?.dob ?? '', last: a?.last || x.last }, today)
    if (typeof r === 'string') return { error: `${x.first}: ${r}` }
  }

  // Imported families may have no mobile on file — ask for it here
  if (!mobile) {
    const current = await p.findByID({ collection: 'users', id: check.userId, depth: 0, overrideAccess: true })
    if (!current.phone) return { error: 'Please add your mobile number — we use it for session reminders and messages from your coach.' }
  }

  const user = await p.update({
    collection: 'users',
    id: check.userId,
    overrideAccess: true,
    data: {
      password,
      firstName: s('firstName') || undefined,
      lastName: s('lastName') || undefined,
      phone: mobile || undefined,
      activated: true,
    },
  })
  await recordSignupConsent(p, user, { marketingOptIn: fd.get('marketingOptIn') === 'on' }, await requestMeta())
  if (waiting.length) await completePendingPlayers(p, user.id, answers).catch((e) => p.logger.error({ err: e, msg: 'Saving imported players’ details failed' }))
  await consumeInvite(p, check.invite.id)
  await linkGuestRecords(p, user)
  try {
    const { saveCodeOnAccount } = await import('@/referrals/service')
    const { referralCodeFrom } = await import('@/referrals/capture')
    await saveCodeOnAccount(p, user.id, await referralCodeFrom(null))
  } catch {}

  const { token } = await p.login({ collection: 'users', data: { email: user.email, password } })
  if (token) {
    ;(await cookies()).set(`${p.config.cookiePrefix}-token`, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: p.collections.users.config.auth.tokenExpiration,
    })
  }
  // From the portal launch email: straight on to "Get the app" (add to home screen + notifications)
  const next = s('next')
  redirect(/^\/account(\/[a-z-]+)?$/.test(next) ? next : '/account?welcome=1')
}

/** Logged-in member changes marketing email / SMS separately. Service messages can't be turned off. */
export async function savePreferences(_prev: ConsentFormState, fd: FormData): Promise<ConsentFormState> {
  const user = await currentUser()
  if (!user) return { error: 'Please log in again.' }
  const p = await payload()
  const fresh = await p.findByID({ collection: 'users', id: user.id, depth: 0, overrideAccess: true })
  await updateMarketingPreferences(p, fresh, { email: fd.get('marketingEmail') === 'on', sms: fd.get('marketingSms') === 'on' }, 'profile', await requestMeta())
  if (fresh.consentReviewStatus === 'pending' || fresh.consentReviewStatus === 'sent') {
    await p.update({ collection: 'users', id: fresh.id, data: { consentReviewStatus: 'confirmed' }, overrideAccess: true })
  }
  return { saved: true }
}

/** Existing members, from the one-time "confirm your preferences" email (no login needed). Opt-in, unticked by default. */
export async function confirmPreferencesFromEmail(_prev: ConsentFormState, fd: FormData): Promise<ConsentFormState> {
  if (fd.get('serviceConsent') !== 'on') return { error: 'Please agree to receive service messages so we can keep managing your bookings and account.' }
  const p = await payload()
  const check = await checkInvite(p, String(fd.get('invite') ?? ''), 'confirm-consent')
  if (!check.ok) return { error: check.reason === 'used' ? 'You’ve already confirmed your preferences — log in to change them any time.' : 'This link is no longer valid. Log in to set your preferences.' }
  const meta = await requestMeta()
  const user = await p.findByID({ collection: 'users', id: check.userId, depth: 0, overrideAccess: true })
  await recordConsent(p, user, { channel: 'service', action: 'granted', wording: CONSENT_WORDING.service, source: 'consent_email', basis: 'express' }, meta)
  const refreshed = await p.findByID({ collection: 'users', id: user.id, depth: 0, overrideAccess: true })
  await updateMarketingPreferences(p, refreshed, { email: fd.get('marketingEmail') === 'on', sms: fd.get('marketingSms') === 'on' }, 'consent_email', meta)
  await p.update({ collection: 'users', id: user.id, data: { consentReviewStatus: 'confirmed' }, overrideAccess: true })
  await consumeInvite(p, check.invite.id)
  return { saved: true }
}
