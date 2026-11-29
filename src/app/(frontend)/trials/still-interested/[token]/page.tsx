import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { payload } from '@/lib/payload'
import { formatDate } from '@/lib/format'
import { groupLabel } from '@/lib/age-groups'
import { playingYear } from '@/selections/board'
import { NOT_INTERESTED_REASONS } from '@/selections/trial-groups'
import { TrialGroupError, answerNo, answerYes, bookTrial, interestPage, readInterestToken } from '@/selections/trial-group-service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Still interested?', robots: { index: false } }

const back = (token: string, q: string) => `/trials/still-interested/${encodeURIComponent(token)}?${q}`

async function book(fd: FormData) {
  'use server'
  const token = String(fd.get('token') ?? '')
  const id = readInterestToken(token)
  if (!id) return
  try {
    await bookTrial(await payload(), id, Number(fd.get('entry')), Number(fd.get('session')))
  } catch (e) {
    redirect(back(token, `a=yes&error=${encodeURIComponent(e instanceof TrialGroupError ? e.message : 'Something went wrong — please try again.')}`))
  }
  redirect(back(token, `a=yes&booked=${Number(fd.get('entry'))}`))
}

async function decline(fd: FormData) {
  'use server'
  const token = String(fd.get('token') ?? '')
  const id = readInterestToken(token)
  if (!id) return
  const reason = String(fd.get('reason') ?? '')
  await answerNo(await payload(), id, { reason: (NOT_INTERESTED_REASONS as readonly string[]).includes(reason) ? reason : null, text: String(fd.get('text') ?? '').trim() || null })
  redirect(back(token, 'done=no'))
}

const when = (iso: string) => formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })

/**
 * From the "we missed you at trials" email (signed link, no login). Yes → the next trials for the player's age group,
 * booked in one tap (or "we'll be in touch"). No → an optional reason, confirmed with a button.
 */
export default async function StillInterested({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ a?: string; booked?: string; done?: string; error?: string }> }) {
  const token = decodeURIComponent((await params).token)
  const sp = await searchParams
  const id = readInterestToken(token)
  if (!id) notFound()
  const p = await payload()
  if (sp.a === 'yes') await answerYes(p, id)
  const data = await interestPage(p, id)
  if (!data) notFound()
  const names = data.players.map((x) => x.e.player.firstName)
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
  const h1 = 'font-[family-name:var(--font-barlow)] text-4xl font-extrabold uppercase'
  const answeredNo = sp.done === 'no' || data.players.every((x) => x.row.response === 'no')

  if (answeredNo) {
    return (
      <div className="container-x max-w-xl py-20 text-center" data-interest="no">
        <h1 className={h1}>Thanks for letting us know</h1>
        <p className="mt-4 text-muted">We’ve taken {who} off the list for this intake. If anything changes, you’re always welcome to register again on our website.</p>
      </div>
    )
  }

  if (sp.a === 'no') {
    return (
      <div className="container-x max-w-xl py-16" data-interest="ask-no">
        <h1 className={h1}>No longer interested?</h1>
        <p className="mt-3 text-muted">No problem — thanks for letting us know about {who}. If you don’t mind, tell us why (optional).</p>
        <form action={decline} className="mt-6 space-y-4">
          <input type="hidden" name="token" value={token} />
          <label className="grid gap-1 text-sm font-semibold">Reason
            <select name="reason" defaultValue="" className="min-h-12 rounded-xl border border-line bg-surface px-3 font-normal">
              <option value="">Prefer not to say</option>
              {NOT_INTERESTED_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">Anything else? (optional)<textarea name="text" rows={3} maxLength={300} className="rounded-xl border border-line bg-surface px-3 py-2 font-normal" /></label>
          <button type="submit" className="w-full rounded-full bg-brand px-6 py-3.5 font-semibold text-white">Confirm — no longer interested</button>
          <p className="text-center text-sm"><Link href={back(token, 'a=yes')} className="underline">Actually, we’re still interested</Link></p>
        </form>
      </div>
    )
  }

  if (sp.a === 'yes') {
    const anyTrials = data.players.some((x) => x.trials.length)
    return (
      <div className="container-x max-w-2xl py-16" data-interest="yes">
        <h1 className={h1}>Great — thanks!</h1>
        {sp.error && <p role="alert" className="mt-4 rounded-xl border border-red-500/50 p-4 text-red-700">{sp.error}</p>}
        {!anyTrials && <p className="mt-4 text-muted" data-no-trials>Thanks — we’ll be in touch with the next trial date for {who}.</p>}
        {data.players.map(({ e, row, trials }) => (
          <section key={e.id} className="mt-8" aria-label={e.player.firstName}>
            {(anyTrials || row.bookedSession) && <h2 className="text-xl font-semibold">{e.player.firstName} · {groupLabel(playingYear(e))}</h2>}
            {Number(sp.booked) === e.id || row.bookedSession ? (
              <p className="mt-3 rounded-xl border border-emerald-500/50 bg-emerald-500/10 p-4 font-semibold" data-booked>
                Booked{row.bookedSession && typeof row.bookedSession === 'object' ? ` for ${when(row.bookedSession.start)}` : ''} — we’ve emailed you the details. See you there!
              </p>
            ) : trials.length ? (
              <ul className="mt-3 space-y-2">
                {trials.map((s) => (
                  <li key={s.id}>
                    <form action={book} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-4" data-trial={s.id}>
                      <input type="hidden" name="token" value={token} />
                      <input type="hidden" name="entry" value={e.id} />
                      <input type="hidden" name="session" value={s.id} />
                      <span><strong>{when(s.start)}</strong><span className="block text-sm text-muted">{s.location || '208 Dandelion Drive, Rowville'}</span></span>
                      <button type="submit" className="rounded-full bg-accent px-5 py-2.5 font-semibold text-accent-ink">Book this trial</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : anyTrials ? (
              <p className="mt-3 text-muted">No trials for {groupLabel(playingYear(e))} coming up yet — we’ll be in touch.</p>
            ) : null}
          </section>
        ))}
      </div>
    )
  }

  return (
    <div className="container-x max-w-xl py-20 text-center" data-interest="choose">
      <h1 className={h1}>Still interested?</h1>
      <p className="mt-4 text-muted">Are you still interested in {who} joining the Rowville Eagles?</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href={back(token, 'a=yes')} className="rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink">Yes, I’m still interested</Link>
        <Link href={back(token, 'a=no')} className="rounded-full border border-line px-6 py-3 font-semibold">No longer interested</Link>
      </div>
    </div>
  )
}
