import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireManagement } from '@/lib/management'
import { payload } from '@/lib/payload'
import { formatDate } from '@/lib/format'
import { localYmd } from '@/lib/time'
import { getAgeRules } from '@/lib/age-rules'
import type { SelectionEntry, SelectionRound, TrialGroup, TrialSession } from '@/payload-types'
import { CHIP_CLASS, CHIP_LABEL } from '@/selections/trial-groups'
import { ageLabelOf, dayLabel, decided, dueLabel, groupSummary, mismatches, pendingOutcomes, postTrialBatches, renderPostTrial } from '@/selections/trial-group-service'
import { renderOutcome } from '@/selections/service'
import { Flash } from '../../_shared/Nav'
import { href } from '../../_shared/ctx'
import { groupAction } from '../actions'

export const dynamic = 'force-dynamic'
export const maxDuration = 120
export const metadata: Metadata = { title: 'Trial group', robots: { index: false } }

const btn = 'min-h-10 border px-3 text-xs font-semibold uppercase tracking-[0.12em]'
const when = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const inTime = (iso: string, now: Date) => {
  const m = Math.round((new Date(iso).getTime() - now.getTime()) / 60000)
  if (m <= 0) return 'any minute now'
  const h = Math.floor(m / 60)
  return h ? `in ${h}h ${m % 60}m` : `in ${m}m`
}
const RESPONSE: Record<string, string> = { yes: 'Yes — still interested', no: 'No longer interested', none: 'No response' }

export default async function GroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string; program?: string; round?: string }> }) {
  const me = await requireManagement('/management/selections/groups')
  void me
  const { id } = await params
  const sp = await searchParams
  const p = await payload()
  const g = (await p.findByID({ collection: 'trial-groups', id: Number(id), depth: 1, overrideAccess: true, disableErrors: true })) as TrialGroup | null
  if (!g) notFound()
  const now = new Date()
  const back = href(`/management/selections/groups/${g.id}`, { program: sp.program, round: sp.round })
  const sessions = (g.sessions ?? []).filter((s): s is TrialSession => typeof s === 'object').sort((a, b) => a.start.localeCompare(b.start))
  const { prog, chip } = await groupSummary(p, g, now)
  const batches = g.postTrial?.status === 'sent' ? [] : await postTrialBatches(p, g)
  const sampleA = batches.find((b) => b.kind === 'attended')
  const sampleB = batches.find((b) => b.kind === 'missed')
  const previewA = sampleA ? await renderPostTrial(p, g, sampleA) : null
  const previewB = sampleB ? await renderPostTrial(p, g, sampleB) : null
  const { docs: followups } = await p.find({ collection: 'trial-followups', where: { group: { equals: g.id } }, sort: 'playerName', limit: 1000, depth: 1, overrideAccess: true, pagination: false })
  const wrong = g.postTrial?.status === 'sent' ? await mismatches(p, g) : []
  const pending = await pendingOutcomes(p, g)
  const round = (await p.findByID({ collection: 'selection-rounds', id: typeof g.round === 'object' ? g.round.id : g.round, depth: 1, overrideAccess: true })) as SelectionRound
  const rules = await getAgeRules(p)
  const outcomeKinds = pending.reduce<Record<string, number>>((m, e) => {
    const k = e.outcomeQueued ?? 'another'
    m[k] = (m[k] ?? 0) + 1
    return m
  }, {})
  const sample = pending.find((e) => e.outcomeQueued)
  const outcomePreview = sample ? renderOutcome(sample, round, rules) : null
  const undecided = prog.players.filter((x) => x.attended && !decided(x.e)).map((x) => x.e)
  const { docs: managers } = await p.find({ collection: 'users', where: { roles: { in: ['admin', 'committee'] } }, sort: 'firstName', limit: 100, depth: 0, overrideAccess: true, pagination: false, select: { firstName: true, lastName: true, email: true } })
  const chosen = new Set((g.reminderRecipients ?? []).map((u) => (typeof u === 'object' ? u.id : u)))
  const released = g.outcomes?.status === 'released'
  const Form = ({ op, children, className = '' }: { op: string; children: React.ReactNode; className?: string }) => (
    <form action={groupAction} className={className}>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="group" value={g.id} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  )
  const meetingYmd = g.meeting?.at ? localYmd(new Date(g.meeting.at)) : ''
  const meetingTime = g.meeting?.at ? formatDate(g.meeting.at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''

  return (
    <div className="space-y-8">
      <Link href={href('/management/selections/groups', { program: sp.program, round: sp.round })} className="text-sm text-muted hover:text-ink">← Trial groups</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold uppercase tracking-tight">{g.name}</h1>
          <p className="mt-1 text-muted">{ageLabelOf(g)} · {sessions.map((s) => when(s.start)).join(' + ')}</p>
          <p className="mt-1">Selection due <strong data-due>{dueLabel(g)}</strong> · families told <strong data-decision>{g.decisionYmd ? dayLabel(g.decisionYmd) : '—'}</strong></p>
        </div>
        {g.attendanceCompleteAt && <span className={`border px-3 py-1.5 text-sm font-semibold ${CHIP_CLASS[chip]}`} data-chip={chip}>{CHIP_LABEL[chip]} · {prog.decided} of {prog.total} decided</span>}
      </div>
      <Flash done={sp.done} error={sp.error} />

      {/* 1. Attendance */}
      <section className="space-y-3 border border-line p-5" aria-label="Attendance">
        <h2 className="font-display text-xl font-semibold uppercase">1 · Attendance</h2>
        <ul className="space-y-1 text-sm">
          {sessions.map((s) => (
            <li key={s.id} data-night={s.id}>
              {s.attendanceDoneAt ? '✓' : '·'} {when(s.start)} — {s.attendanceDoneAt ? `done ${when(s.attendanceDoneAt)}` : 'not marked yet'} · <Link href={`/management/selections/sessions/${s.id}`} className="underline">tick list</Link>
            </li>
          ))}
        </ul>
        {g.attendanceCompleteAt ? (
          <p className="text-sm text-emerald-300" data-complete>Attendance complete {when(g.attendanceCompleteAt)}{g.manualCompleteAt ? ' (marked complete by hand)' : ''}.</p>
        ) : (
          <Form op="complete">
            <p className="mb-2 text-sm text-muted">Attendance is complete when every night is marked done. If a night was cancelled, mark the trials complete instead.</p>
            <button className={`${btn} border-white`}>Mark trials complete</button>
          </Form>
        )}
      </section>

      {/* 2. After-trial emails */}
      <section className="space-y-3 border border-line p-5" aria-label="After-trial emails">
        <h2 className="font-display text-xl font-semibold uppercase">2 · After-trial emails</h2>
        {!g.attendanceCompleteAt && <p className="text-sm text-muted">They’re queued once attendance is complete, and go at 7pm that evening — so there’s time to fix any mistakes first.</p>}
        {g.postTrial?.status === 'queued' && g.postTrial.sendAt && (
          <p className="text-sm" data-post-trial="queued">Sending <strong>{when(g.postTrial.sendAt)}</strong> ({inTime(g.postTrial.sendAt, now)}).</p>
        )}
        {g.postTrial?.status === 'held' && <p className="text-sm text-amber-300" data-post-trial="held">Held — nothing will go until you resume or press Send now.</p>}
        {g.postTrial?.status !== 'sent' && g.attendanceCompleteAt && (
          <>
            <p className="text-sm" data-batches>
              {batches.filter((b) => b.kind === 'attended').length} “thanks for coming” · {batches.filter((b) => b.kind === 'missed').length} “we missed you” (one per family — siblings together). Recalculated from attendance until they go.
            </p>
            <div className="flex flex-wrap gap-2">
              <Form op="send-now"><button className={`${btn} border-white`}>Send now</button></Form>
              {g.postTrial?.status === 'held' ? <Form op="resume"><button className={`${btn} border-line`}>Resume schedule</button></Form> : <Form op="hold"><button className={`${btn} border-amber-400/60 text-amber-200`}>Hold</button></Form>}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {previewA && <figure><figcaption className="mb-1 text-xs text-muted">Attended — e.g. {sampleA!.names} · “{previewA.subject}”</figcaption><iframe title="Attended email preview" srcDoc={previewA.html} className="h-[520px] w-full border border-line bg-white" /></figure>}
              {previewB && <figure><figcaption className="mb-1 text-xs text-muted">Did not attend — e.g. {sampleB!.names} · “{previewB.subject}”</figcaption><iframe title="Did not attend email preview" srcDoc={previewB.html} className="h-[520px] w-full border border-line bg-white" /></figure>}
            </div>
          </>
        )}
        {g.postTrial?.status === 'sent' && (
          <>
            <p className="text-sm text-emerald-300" data-post-trial="sent">Sent {g.postTrial.sentAt ? when(g.postTrial.sentAt) : ''}.</p>
            {wrong.map(({ f, should }) => (
              <Form key={f.id} op="resend" className="flex flex-wrap items-center gap-3 border border-amber-400/60 p-3 text-sm">
                <input type="hidden" name="followup" value={f.id} />
                <span data-mismatch={f.playerName}>⚠ {f.playerName}: sent “{f.kind === 'missed' ? 'did not attend' : 'attended'}” email — now marked {should === 'attended' ? 'present' : 'absent'}.</span>
                <button className={`${btn} border-white`}>Send the correct email</button>
              </Form>
            ))}
            <table className="w-full text-left text-sm" aria-label="Families">
              <thead className="text-xs text-muted"><tr><th className="py-1">Player</th><th>Email</th><th>Still interested?</th></tr></thead>
              <tbody className="divide-y divide-line">
                {followups.map((f) => (
                  <tr key={f.id} data-followup={f.playerName}>
                    <td className="py-1.5">{f.playerName}</td>
                    <td>{f.kind === 'attended' ? 'Thanks for coming' : 'We missed you'}{f.resentAt ? ' (corrected)' : ''}</td>
                    <td data-response={f.response ?? (f.kind === 'missed' ? 'waiting' : '')}>
                      {f.kind === 'missed' ? (f.response ? RESPONSE[f.response] : f.reminderAt ? 'Waiting — reminder sent' : 'Waiting') : ''}
                      {f.response === 'no' && (f.reason || f.reasonText) ? <span className="block text-xs text-muted">{[f.reason, f.reasonText].filter(Boolean).join(' — ')}</span> : null}
                      {f.bookedSession && typeof f.bookedSession === 'object' ? <span className="block text-xs text-emerald-300">Booked {when(f.bookedSession.start)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      {/* 3. Selection */}
      <section className="space-y-3 border border-line p-5" aria-label="Selection">
        <h2 className="font-display text-xl font-semibold uppercase">3 · Selection</h2>
        <p className="text-sm" data-progress>{prog.decided} of {prog.total} trialists who attended have an outcome.{prog.left ? ` Still to decide: ${undecided.map((e: SelectionEntry) => `${e.player.firstName} ${e.player.lastName}`).join(', ')}.` : ''}</p>
        <p className="text-sm"><Link href={href('/management/selections/trialists', { program: sp.program, round: sp.round, session: sessions[0]?.id })} className="underline">Mark outcomes on the Trialists page →</Link></p>
        <Form op="meeting" className="flex flex-wrap items-end gap-3 text-sm">
          <span className="w-full font-semibold">Coaches’ selection meeting</span>
          <label className="grid gap-1">Date<input type="date" name="date" defaultValue={meetingYmd} className="min-h-10 border border-line bg-surface px-2" /></label>
          <label className="grid gap-1">Time<input type="time" name="time" defaultValue={meetingTime} className="min-h-10 border border-line bg-surface px-2" /></label>
          <label className="grid flex-1 gap-1">Location / notes<input name="notes" defaultValue={g.meeting?.notes ?? ''} className="min-h-10 border border-line bg-surface px-2" /></label>
          <button className={`${btn} border-white`}>Save meeting</button>
        </Form>
      </section>

      {/* 4. Outcomes */}
      <section className="space-y-3 border border-line p-5" aria-label="Outcomes">
        <h2 className="font-display text-xl font-semibold uppercase">4 · Outcomes</h2>
        {released ? (
          <p className="text-sm text-emerald-300" data-outcomes="released">Released {g.outcomes?.releasedAt ? when(g.outcomes.releasedAt) : ''}.{pending.length ? ` ${pending.length} more ready since then.` : ''}</p>
        ) : (
          <p className="text-sm" data-outcomes={g.outcomes?.status ?? 'waiting'}>
            {g.outcomes?.status === 'held' ? 'Held — they won’t go automatically. ' : ''}
            All families hear together at <strong>{g.outcomes?.releaseAt ? when(g.outcomes.releaseAt) : '—'}</strong>{prog.complete ? '' : ', once every trialist who attended has an outcome'}. Nothing goes one at a time.
          </p>
        )}
        <p className="text-sm text-muted" data-pending={pending.length}>Ready to send: {Object.entries(outcomeKinds).map(([k, n]) => `${n} ${k === 'another' ? 'another trial' : k}`).join(' · ') || 'none yet'}</p>
        {outcomePreview && (
          <details className="text-sm"><summary className="cursor-pointer underline">Preview — {sample!.player.firstName} ({outcomePreview.kind})</summary>
            <div className="mt-2 border border-line bg-white/5 p-4"><p className="font-semibold">{outcomePreview.subject}</p><div className="mt-2 space-y-2" dangerouslySetInnerHTML={{ __html: outcomePreview.bodyHtml }} /></div>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          {pending.length > 0 && <Form op="release"><button className={`${btn} border-white`}>{released ? `Send ${pending.length} more now` : 'Release outcomes now'}</button></Form>}
          {!released && (g.outcomes?.status === 'held' ? <Form op="unhold-outcomes"><button className={`${btn} border-line`}>Send on the decision date</button></Form> : <Form op="hold-outcomes"><button className={`${btn} border-amber-400/60 text-amber-200`}>Hold</button></Form>)}
        </div>
      </section>

      {/* 5. Reminders */}
      <Form op="recipients" className="space-y-3 border border-line p-5 text-sm">
        <h2 className="font-display text-xl font-semibold uppercase">Reminders go to</h2>
        <p className="text-muted">Email, a notification in Management and a phone notification. Untick everyone to send to all Management.</p>
        <div className="flex flex-wrap gap-4">
          {managers.map((u) => <label key={u.id} className="flex items-center gap-2"><input type="checkbox" name="recipients" value={u.id} defaultChecked={chosen.has(u.id)} /> {[u.firstName, u.lastName].filter(Boolean).join(' ') || u.email}</label>)}
        </div>
        <button className={`${btn} border-white`}>Save</button>
        {(g.remindersSent ?? []).length > 0 && <p className="text-xs text-muted">Sent so far: {(g.remindersSent ?? []).join(', ')}</p>}
      </Form>
    </div>
  )
}
