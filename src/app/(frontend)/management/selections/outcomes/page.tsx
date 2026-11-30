import type { Metadata } from 'next'
import Link from 'next/link'
import { requireManagement } from '@/lib/management'
import { getAgeRules } from '@/lib/age-rules'
import { groupLabel } from '@/lib/age-groups'
import { playingYear } from '@/selections/board'
import { lastTrialDates, renderOutcome } from '@/selections/service'
import { loadSelection, nameOf } from '@/selections/board-data'
import { SelectionsNav, Flash } from '../_shared/Nav'
import { href, selectionContext, type Search } from '../_shared/ctx'
import { sendOutcomesAction, sendSomeOutcomesAction } from '../v2-actions'
import { DrawerHost } from '../_shared/DrawerHost'
import { ConfirmButton } from '@/components/ConfirmButton'
import { bookletHtml, loadBooklet } from '@/selections/booklet'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
export const metadata: Metadata = { title: 'Send outcome emails', robots: { index: false } }

const KIND = { successful: 'Successful', selected: 'Selected', unsuccessful: 'Unsuccessful' } as const
const TONE = { successful: 'border-emerald-400/60 text-emerald-200', selected: 'border-emerald-400/60 text-emerald-200', unsuccessful: 'border-red-400/50 text-red-200' } as const
const btn = 'min-h-9 border px-2.5 text-xs font-semibold uppercase tracking-[0.08em]'

/** Review & send: a summary of the outcomes waiting, a preview of each email, then one confirmed send. */
export default async function OutcomesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireManagement('/management/selections/outcomes')
  const sp = await searchParams
  const { p, program, rounds, round, age } = await selectionContext(sp)
  const data = round ? await loadSelection(p, round) : null
  const rules = await getAgeRules(p)
  // Players in a trial group hear on their group's decision date (Trial groups tab); this page is for everyone else
  const { notInGroups } = await import('@/selections/trial-group-service')
  const free = round ? new Set(await notInGroups(p, round.id)) : new Set<number>()
  const queuedAll = (data?.entries ?? []).filter((e) => e.outcomeQueued)
  const queued = queuedAll.filter((e) => free.has(e.id))
  const dates = await lastTrialDates(p, queued.map((e) => e.id))
  const previews = round ? queued.map((e) => ({ e, r: renderOutcome(e, round, rules, { trialDate: dates.get(e.id) }) })) : []
  const kinds = (['successful', 'selected', 'unsuccessful'] as const).filter((k) => previews.some((x) => x.r.kind === k))
  const noProgram = round && !round.program && previews.some((x) => x.r.kind !== 'unsuccessful')
  const back = href('/management/selections/outcomes', { program, round: round?.id })
  const booklet = round?.kind === 'rowville' && previews.some((x) => x.r.kind === 'successful') ? await loadBooklet(p, { fetchFile: false }) : null
  // Waiting players by age group (oldest first), as on the Selected page
  const byAge = [...new Set(previews.map((x) => playingYear(x.e)))].sort((a, b) => a - b).map((y) => ({ year: y, items: previews.filter((x) => playingYear(x.e) === y).sort((a, b) => nameOf(a.e).localeCompare(nameOf(b.e))) }))
  return (
    <div className="space-y-6">
      <SelectionsNav active="outcomes" program={program} rounds={rounds} round={round} age={age} ages={data?.ages ?? []} queued={queued.length} title="Send outcome emails" intro="Nothing goes to families until you confirm below." />
      <Flash done={sp.done} error={sp.error} />
      {queuedAll.length > queued.length && <p className="border border-line p-4 text-sm" data-grouped-note>{queuedAll.length - queued.length} outcome{queuedAll.length - queued.length === 1 ? '' : 's'} for players in trial groups go on each group’s decision date — see <Link href={href('/management/selections/groups', { program, round: round?.id })} className="underline">Trial groups</Link>.</p>}
      {!queued.length && <p className="border border-line p-6 text-muted">No outcomes waiting. Mark players on the <Link href={href('/management/selections/trialists', { program, round: round?.id })} className="underline">Trialists</Link> page first.</p>}
      {queued.length > 0 && round && (
        <>
          <p className="font-display text-2xl font-semibold uppercase" data-summary>
            {kinds.map((k) => `${previews.filter((x) => x.r.kind === k).length} ${KIND[k].toLowerCase()}`).join(' · ')}
          </p>
          {noProgram && <p role="alert" className="border border-red-400/40 p-3 text-sm text-red-200">This round has no registration program, so successful players would have nothing to pay. Set it in Admin → Selection rounds → {round.title} → Program.</p>}
          {kinds.map((k) => {
            const items = previews.filter((x) => x.r.kind === k)
            const sample = items[0].r
            return (
              <section key={k} className="space-y-3 border border-line p-5" aria-label={KIND[k]} data-kind={k}>
                <h2 className="font-display text-xl font-semibold uppercase">{KIND[k]} · {items.length}</h2>
                <p className="text-sm text-muted">{items.map((x) => `${nameOf(x.e)} (${groupLabel(playingYear(x.e))})`).join(', ')}</p>
                <div className="border border-line bg-white/5 p-4 text-sm">
                  <p className="text-xs uppercase tracking-wider text-muted">Example — {nameOf(items[0].e)}</p>
                  <p className="mt-2 font-semibold">{sample.subject}</p>
                  <div className="mt-2 space-y-2" dangerouslySetInnerHTML={{ __html: sample.bodyHtml + (k === 'successful' && booklet ? bookletHtml(booklet) : '') }} />
                  {k !== 'unsuccessful' && <p className="mt-3 text-xs text-muted">Includes a “Complete registration” button with their payment link.</p>}
                  {k === 'successful' && round.kind === 'rowville' && (booklet ? (
                    <p className="mt-1 text-xs text-emerald-300" data-booklet-attached>📎 Attached: {booklet.filename}</p>
                  ) : (
                    <p className="mt-1 text-xs text-amber-300" data-booklet-missing>No program booklet attached — choose one in <Link href={href('/management/selections/settings', { program, round: round.id })} className="underline">Trial settings</Link>.</p>
                  ))}
                  {sample.sms && <p className="mt-3 text-xs"><strong>Text:</strong> {sample.sms}</p>}
                  {sample.missing.length > 0 && <p className="mt-2 text-xs text-amber-300">Unknown merge fields: {sample.missing.join(' ')}</p>}
                </div>
              </section>
            )
          })}
          <form action={sendSomeOutcomesAction} className="space-y-3" aria-label="Send by player or age group">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="round" value={round.id} />
            <h2 className="font-display text-xl font-semibold uppercase">Waiting to send</h2>
            <p className="text-sm text-muted">Send one player at a time, or a whole age group. Each button asks you to confirm first.</p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {byAge.map(({ year, items }) => (
                <section key={year} className="border border-line p-3" aria-label={groupLabel(year)} data-age-group={year}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                    <h3 className="font-display text-lg font-semibold uppercase">{groupLabel(year)} <span className="text-sm font-normal normal-case text-muted">· {items.length} waiting</span></h3>
                    <ConfirmButton name="send" value={`age:${year}`} message={`Send ${items.length} outcome email${items.length === 1 ? '' : 's'} for ${groupLabel(year)} now? Families receive them straight away.`} className={`${btn} border-white`}>Send {groupLabel(year)} ({items.length})</ConfirmButton>
                  </div>
                  <ul className="divide-y divide-line">
                    {items.map(({ e, r }) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 py-2 text-sm" data-waiting={nameOf(e)} data-kind={r.kind}>
                        <span className="min-w-0">
                          <button type="button" data-open-player={e.id} className="text-left font-semibold underline decoration-line underline-offset-4 hover:decoration-white">{nameOf(e)}</button>
                          <span className={`ml-2 inline-block border px-1.5 text-[10px] font-semibold uppercase tracking-wider ${TONE[r.kind]}`}>{KIND[r.kind]}</span>
                          {e.squad && typeof e.squad === 'object' ? <span className="block text-xs text-muted">{e.squad.name}</span> : null}
                        </span>
                        <ConfirmButton name="send" value={`id:${e.id}`} message={`Send ${nameOf(e)}’s ${KIND[r.kind].toLowerCase()} email now? The family receives it straight away.`} className={`${btn} shrink-0 border-line`}>Send</ConfirmButton>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </form>
          <form action={sendOutcomesAction} className="border-2 border-amber-400/70 p-5" aria-label="Send outcome emails">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="round" value={round.id} />
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="confirm" className="mt-1" /> <span>Send all {queued.length}: I’ve checked these outcomes — send the emails now. Families receive them straight away; this can’t be undone.</span></label>
            <button disabled={Boolean(noProgram)} className="mt-4 min-h-11 bg-white px-5 text-xs font-semibold uppercase tracking-[0.15em] text-black disabled:opacity-40">Send {queued.length} outcome email{queued.length === 1 ? '' : 's'}</button>
          </form>
          <p className="text-sm"><Link href={href('/management/selections/messages', { program, round: round.id })} className="underline">Edit the email templates →</Link></p>
        </>
      )}
      <DrawerHost />
    </div>
  )
}
