import Link from 'next/link'
import type { Metadata } from 'next'
import { payload, formatDate } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { birthYearOf } from '@/lib/age-groups'
import { feeText, squadByJoinToken, squadLimit, yearAllowed } from '@/tournaments/service'
import { joinAction } from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Join a tournament squad', robots: { index: false } }

const input = 'mt-1 w-full border border-line bg-surface px-3 py-2.5'
const btn = 'min-h-12 bg-white px-8 text-sm font-semibold uppercase tracking-[0.15em] text-black'

/** A squad's join link: families choose (or add) their player and take a place. */
export default async function JoinPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params
  const sp = await searchParams
  const p = await payload()
  const found = await squadByJoinToken(p, token)
  const shell = (body: React.ReactNode) => (
    <div data-brand="academy" data-page-brand="academy" className="min-h-[70vh]"><div className="container-x max-w-2xl py-14">{body}</div></div>
  )
  if (!found) return shell(<><p className="eyebrow">Rowville Foundation Academy · Tournament</p><h1 className="mt-3 font-display text-4xl font-semibold uppercase">This link isn’t open</h1><p className="mt-3 text-muted">The squad’s join link has been turned off. Contact the Academy if you’d like a place.</p></>)
  const { s, t, room, closed, link, usedUp } = found
  // A player's special price link: their name filled in, that price (e.g. some days only), used once
  const fee = link ? link.price : (t.fee ?? 0)
  const pay = fee ? `Join & pay $${fee.toFixed(2)}` : 'Join the squad'
  const years = link ? [] : ((s.birthYears ?? []).filter(Boolean) as number[])
  const user = await currentUser()
  const kids = user ? (await p.find({ collection: 'participants', where: { account: { equals: user.id }, status: { not_equals: 'inactive' } }, sort: 'firstName', limit: 20, depth: 0, overrideAccess: true, pagination: false })).docs : []
  const eligible = kids.filter((k) => yearAllowed(years, k.dateOfBirth))
  const same = (a?: string | null, b?: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()
  const match = link ? eligible.find((k) => same(k.firstName, link.firstName) && same(k.lastName, link.lastName)) : undefined
  const taken = new Set(found.list.filter((i) => ['accepted', 'paid'].includes(i.status)).map((i) => (typeof i.participant === 'object' ? i.participant.id : i.participant)))
  const rows: [string, string | null | undefined][] = [
    ['Squad', s.name],
    ['When', formatDate(t.startDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })],
    ['Arrive', t.arrivalTime],
    ['Where', t.venue],
    ['Players born', years.length ? years.join(' or ') : null],
    link ? ['Player', `${link.firstName} ${link.lastName}`] : ['Places left', `${room} of ${squadLimit(t, s)}`],
    ['Fee', feeText(t, link)],
    ['Join by', formatDate(t.rsvpDeadline, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })],
  ]
  const open = !closed && room > 0
  const newPlayer = (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm">Player first name<input name="playerFirst" autoComplete="off" defaultValue={link?.firstName ?? ''} className={input} /></label>
      <label className="text-sm">Player last name<input name="playerLast" autoComplete="off" defaultValue={link?.lastName ?? ''} className={input} /></label>
      <label className="text-sm">Date of birth<input name="dob" type="date" max={new Date().toISOString().slice(0, 10)} className={input} /></label>
    </div>
  )
  return shell(
    <>
      <p className="eyebrow">Rowville Foundation Academy · Tournament</p>
      <h1 className="mt-3 font-display text-4xl font-semibold uppercase tracking-tight sm:text-5xl">{t.name}</h1>
      <p className="mt-3 text-lg text-muted">{link ? `${link.firstName} is invited to play in ${s.name}.` : `Join ${s.name}.`}</p>
      {link && <p className="mt-3 border border-line p-3 text-sm" data-special-price-link>Your price: <strong>{feeText(t, link)}</strong>. You don’t need an account: add your details below to take the place{fee ? ' and pay' : ''}.</p>}
      {sp.error && <p role="alert" className="mt-6 border border-red-500/60 p-4 text-sm">{sp.error}</p>}
      <dl className="mt-6 divide-y divide-line border border-line text-sm" data-join-details>
        {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}
      </dl>
      {t.whatToBring && <div className="mt-6"><h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">What to bring</h2><p className="mt-1 whitespace-pre-line">{t.whatToBring}</p></div>}
      {!open ? (
        <p className="mt-8 border border-line p-4" data-join-closed>{closed ? 'Joining has closed — the deadline has passed.' : usedUp ? 'This link has already been used to take a place.' : `${s.name} is full.`} Contact the Academy if you’d like to go on a waiting list.</p>
      ) : user ? (
        <form action={joinAction} className="mt-8 space-y-4" aria-label="Join">
          <input type="hidden" name="token" value={token} />
          <fieldset className="space-y-2">
            <legend className="font-semibold">Who’s playing?</legend>
            {eligible.map((k, i) => (
              <label key={k.id} className="flex items-center gap-3 border border-line p-3 text-sm">
                <input type="radio" name="player" value={k.id} defaultChecked={link ? k.id === match?.id : i === 0} disabled={taken.has(k.id)} />
                {k.firstName} {k.lastName} <span className="text-muted">{birthYearOf(k.dateOfBirth) ?? ''}{taken.has(k.id) ? ' · already in the squad' : ''}</span>
              </label>
            ))}
            <label className="flex items-center gap-3 border border-line p-3 text-sm"><input type="radio" name="player" value="new" defaultChecked={link ? !match : !eligible.length} /> Another player</label>
            <details open={link ? !match : !eligible.length} className="text-sm"><summary className="cursor-pointer text-muted">Another player’s details</summary><div className="mt-3">{newPlayer}</div></details>
            {years.length > 0 && kids.length > eligible.length && <p className="text-xs text-muted">Only players born in {years.join(' or ')} are shown.</p>}
          </fieldset>
          <button className={btn}>{pay}</button>
          {fee ? <p className="text-xs text-muted">You’ll go to payment next — the place is confirmed once the fee is paid.</p> : null}
        </form>
      ) : (
        <div className="mt-8 space-y-6">
          <p className="border border-line p-4 text-sm">Already have an account? <Link href={`/login?next=${encodeURIComponent(`/tournaments/join/${token}`)}`} className="font-semibold underline">Log in</Link> to choose your player.</p>
          <form action={joinAction} className="space-y-4" aria-label="Join as a new family">
            <input type="hidden" name="token" value={token} />
            <h2 className="font-semibold">New to Rowville Foundation Academy?</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Your first name<input name="parentFirst" required autoComplete="given-name" className={input} /></label>
              <label className="text-sm">Your last name<input name="parentLast" required autoComplete="family-name" className={input} /></label>
              <label className="text-sm">Email<input name="email" type="email" required autoComplete="email" defaultValue={link?.email ?? ''} className={input} /></label>
              <label className="text-sm">Mobile<input name="mobile" type="tel" required autoComplete="tel" placeholder="0412 345 678" defaultValue={link?.mobile ? link.mobile.replace(/^\+61/, '0') : ''} className={input} /></label>
            </div>
            {newPlayer}
            <button className={btn}>{pay}</button>
            <p className="text-xs text-muted">We’ll set up a free family account so you can see the details and pay.{years.length ? ` For players born in ${years.join(' or ')}.` : ''}</p>
          </form>
        </div>
      )}
    </>,
  )
}
