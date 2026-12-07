import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { formatPhone } from '@/lib/phone'
import { refreshEmailStatus } from '@/lib/email-status'
import { commsIssues, familiesOf, familyLog, logsFor, sentSince } from '@/tournaments/contact'
import type { TournamentInvite } from '@/payload-types'
import { loadTournament, relId } from '../../../../../data'
import { contactPath, teamPath } from '../../../../../paths'
import { resendInvite, updateContact } from '../../../../../contact-actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Player contact', robots: { index: false } }

const input = 'min-h-10 w-full border border-line bg-surface px-2 text-sm'
const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black'
const LABEL: Record<string, string> = { invited: 'No response yet', accepted: 'Accepted, fee unpaid', paid: 'Confirmed', declined: 'Declined', expired: 'Expired', withdrawn: 'Withdrawn' }
const when = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
/** How each message got on, in plain words: green = arrived, orange = didn't. */
const STATUS: Record<string, { text: string; tone: 'good' | 'bad' | 'wait' | 'plain' }> = {
  delivered: { text: 'Delivered', tone: 'good' },
  opened: { text: 'Opened', tone: 'good' },
  sent: { text: 'Sent', tone: 'plain' },
  delayed: { text: 'Delayed', tone: 'wait' },
  bounced: { text: 'Bounced', tone: 'bad' },
  complained: { text: 'Marked as spam', tone: 'bad' },
  failed: { text: 'Not delivered', tone: 'bad' },
  'skipped-opted-out': { text: 'Not sent: texts off', tone: 'bad' },
  'not-configured': { text: 'Not sent (email not set up)', tone: 'wait' },
}
const TONE = { good: 'border-emerald-500/50 text-emerald-300', bad: 'border-amber-400/70 bg-amber-400/10 text-amber-200', wait: 'border-amber-400/40 text-amber-200', plain: 'border-line text-muted' }

/** One player's invite: who it went to, whether each email / text got through, fix the details and send again. */
export default async function InviteContact({ params, searchParams }: { params: Promise<{ id: string; sid: string; iid: string }>; searchParams: Promise<{ done?: string; error?: string }> }) {
  const { id, sid, iid } = await params
  await requireManagement(contactPath(id, sid, iid))
  const sp = await searchParams
  const p = await payload()
  const data = await loadTournament(p, Number(id))
  const s = data?.teams.find((x) => x.id === Number(sid))
  const inv = data?.invites.find((x) => x.id === Number(iid) && relId(x.squad) === Number(sid)) as TournamentInvite | undefined
  if (!data || !s || !inv) notFound()
  const { t } = data
  const account = relId(inv.account)
  const people = account ? ((await familiesOf(p, [account])).get(account) ?? []) : []
  const since = sentSince(inv)
  let logs = await logsFor(p, people, since)
  // Ask the email service about anything still showing just "sent"
  if (await refreshEmailStatus(p, familyLog(logs, people, since))) logs = await logsFor(p, people, since)
  const log = familyLog(logs, people, since)
  const issues = commsIssues({ people, logs, since, waiting: inv.status === 'invited' })
  const canSend = ['invited', 'accepted', 'expired'].includes(inv.status)
  const hidden = (
    <>
      <input type="hidden" name="tournament" value={t.id} />
      <input type="hidden" name="squad" value={s.id} />
      <input type="hidden" name="invite" value={inv.id} />
    </>
  )

  return (
    <div className="max-w-5xl space-y-6 pb-16">
      <header>
        <p><Link href={teamPath(t.id, s.id)} className="text-sm text-muted underline">← {s.name} players</Link></p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">{inv.playerName}</h1>
        <p className="mt-1 text-sm text-muted">{s.name} · {t.name} · <span className="text-ink">{LABEL[inv.status] ?? inv.status}</span>{inv.invitedAt ? ` · invited ${when(inv.invitedAt)}` : ''}{inv.reminderAt ? ` · reminded ${when(inv.reminderAt)}` : ''}</p>
      </header>

      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}

      {issues.length > 0 && (
        <div className="border border-amber-400/70 bg-amber-400/10 p-4" data-comms-issues={issues.length}>
          <p className="font-semibold text-amber-200"><span aria-hidden>⚠</span> Something didn’t get through</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{issues.map((x, n) => <li key={n}>{x.text}</li>)}</ul>
          <p className="mt-2 text-sm text-muted">Check the details below with the family, correct them, and send the invite again.</p>
        </div>
      )}

      {canSend && (
        <form action={resendInvite} className="flex flex-wrap items-center justify-between gap-3 border border-line p-4" aria-label="Send invite again">
          {hidden}
          <p className="text-sm">{inv.status === 'expired' ? 'Sends the invite again with a new link and the current reply-by date.' : 'Sends the same invite again: email to everyone below, a text to their mobiles and an app notification.'}</p>
          <button className={btn}>Send invite again</button>
        </form>
      )}

      <section className="space-y-3" aria-label="Contact details">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-lg font-semibold">Contact details</h2>
          {account && <Link href={`/management/families/${account}`} className="text-sm underline">Family page</Link>}
        </div>
        {people.length ? people.map((u, n) => (
          <form key={u.id} action={updateContact} className="grid gap-3 border border-line p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" data-contact={u.email} aria-label={`Contact details for ${[u.firstName, u.lastName].filter(Boolean).join(' ') || u.email}`}>
            {hidden}
            <input type="hidden" name="user" value={u.id} />
            <p className="text-sm sm:col-span-3"><strong>{[u.firstName, u.lastName].filter(Boolean).join(' ') || 'No name'}</strong> <span className="text-muted">· {n === 0 ? 'account holder' : 'also on the account'}{u.activated ? '' : ' · hasn’t logged in yet'}{u.smsOptOut ? ' · texts off (replied STOP)' : ''}</span></p>
            <label className="grid gap-1 text-xs text-muted">Email<input name="email" type="email" required defaultValue={u.email} className={input} /></label>
            <label className="grid gap-1 text-xs text-muted">Mobile<input name="phone" type="tel" defaultValue={u.phone ? formatPhone(u.phone) : ''} placeholder="04xx xxx xxx" className={input} /></label>
            <button className={btn}>Save</button>
            {canSend && <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" name="resend" defaultChecked /> Send the invite again after saving</label>}
            {n === 0 && <p className="text-xs text-muted sm:col-span-3">The email is also what they log in with. Their bookings and payments stay with the account.</p>}
          </form>
        )) : <p className="border border-line p-4 text-sm text-muted">This player isn’t linked to a family account, so the invite couldn’t be sent. Add the player to a family first.</p>}
      </section>

      <section className="space-y-3" aria-label="Messages sent">
        <h2 className="text-lg font-semibold">Messages since the invite <span className="text-sm font-normal text-muted">· {log.length}</span></h2>
        {log.length ? (
          <div className="overflow-x-auto border border-line">
            <table className="w-full text-sm" data-comms-log>
              <thead className="text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">To</th><th className="px-3 py-2 font-medium">Message</th><th className="px-3 py-2 font-medium">Status</th></tr></thead>
              <tbody className="divide-y divide-line">
                {log.map((m) => {
                  const st = STATUS[m.status ?? ''] ?? { text: m.status ?? '—', tone: 'plain' as const }
                  return (
                    <tr key={m.id} data-message={m.channel} data-message-status={m.status}>
                      <td className="whitespace-nowrap px-3 py-2 align-top">{when(m.createdAt)}</td>
                      <td className="px-3 py-2 align-top"><span className="text-xs text-muted">{m.channel === 'sms' ? 'Text' : 'Email'}</span><span className="block break-all">{m.channel === 'sms' ? formatPhone(m.to) : m.to}</span></td>
                      <td className="max-w-md px-3 py-2 align-top"><span className="line-clamp-2">{m.subject}</span></td>
                      <td className="px-3 py-2 align-top"><span className={`inline-block whitespace-nowrap border px-2 py-0.5 text-xs font-semibold ${TONE[st.tone]}`}>{st.text}</span>{m.error && st.tone !== 'good' && <span className="mt-1 block text-xs text-muted">{m.error}</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="border border-line p-4 text-sm text-muted">No emails or texts recorded since the invite.</p>}
        <p className="text-xs text-muted">“Sent” means it left us. It changes to Delivered or Opened, or to Bounced if the address doesn’t work, once the email or text service reports back. Messages sent before this was added only show Sent.</p>
      </section>
    </div>
  )
}
