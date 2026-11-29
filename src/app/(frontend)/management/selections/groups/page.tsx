import type { Metadata } from 'next'
import Link from 'next/link'
import { requireManagement } from '@/lib/management'
import { formatDate } from '@/lib/format'
import { groupLabel } from '@/lib/age-groups'
import { loadSelection, nameOf } from '@/selections/board-data'
import type { TrialGroup } from '@/payload-types'
import { CHIP_CLASS, CHIP_LABEL } from '@/selections/trial-groups'
import { ageLabelOf, dayLabel, dueLabel, groupSummary, interestedNoTrial } from '@/selections/trial-group-service'
import { SelectionsNav, Flash } from '../_shared/Nav'
import { href, selectionContext, type Search } from '../_shared/ctx'
import { saveGroupAction } from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Trial groups', robots: { index: false } }


const night = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Each intake's trial nights with its selection deadline, decision date and status. */
export default async function GroupsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireManagement('/management/selections/groups')
  const sp = await searchParams
  const { p, program, rounds, round, age } = await selectionContext(sp)
  const data = round ? await loadSelection(p, round) : null
  const { docs: groups } = round ? await p.find({ collection: 'trial-groups', where: { round: { equals: round.id } }, sort: 'firstTrialAt', limit: 200, depth: 1, overrideAccess: true, pagination: false }) : { docs: [] as TrialGroup[] }
  const summaries = await Promise.all((groups as TrialGroup[]).map((g) => groupSummary(p, g)))
  const { docs: sessions } = await p.find({ collection: 'trial-sessions', where: { or: [{ program: { equals: program } }, ...(program === 'eagles' ? [{ program: { exists: false } }] : [])] }, sort: '-start', limit: 100, depth: 0, overrideAccess: true, pagination: false })
  const grouped = new Set(groups.flatMap((g) => (g.sessions ?? []).map((s) => (typeof s === 'object' ? s.id : s))))
  const free = sessions.filter((s) => !grouped.has(s.id))
  const waiting = round ? await interestedNoTrial(p, round.id) : []
  const back = href('/management/selections/groups', { program, round: round?.id })
  return (
    <div className="space-y-8">
      <SelectionsNav active="groups" program={program} rounds={rounds} round={round} age={age} ages={data?.ages ?? []} queued={(data?.entries ?? []).filter((e) => e.outcomeQueued).length} title="Trial groups" intro="Each intake’s trial nights. Selection is due within a week of the first trial, and every family in the group hears on the same day." />
      <Flash done={sp.done} error={sp.error} />
      <ul className="divide-y divide-line border border-line" aria-label="Trial groups">
        {summaries.map(({ g, prog, chip }) => (
          <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm" data-group={g.name}>
            <span>
              <Link href={href(`/management/selections/groups/${g.id}`, { program, round: round?.id })} className="text-base font-semibold underline">{g.name}</Link>
              <span className="block text-muted">{ageLabelOf(g)} · {(g.sessions ?? []).filter((s) => typeof s === 'object').map((s) => night((s as { start: string }).start)).join(' + ')}</span>
              <span className="block text-muted">Selection due {dueLabel(g)} · families told {g.decisionYmd ? dayLabel(g.decisionYmd) : '—'}</span>
            </span>
            <span className="flex flex-wrap items-center gap-3">
              {g.attendanceCompleteAt ? <span data-decided>{prog.decided} of {prog.total} decided</span> : <span className="text-muted">Trials not finished</span>}
              {g.attendanceCompleteAt && <span className={`border px-2 py-1 text-xs font-semibold ${CHIP_CLASS[chip]}`} data-chip={chip}>{CHIP_LABEL[chip]}</span>}
              {g.outcomes?.status === 'released' && <span className="text-xs text-emerald-300">Outcomes sent</span>}
            </span>
          </li>
        ))}
        {!summaries.length && <li className="p-4 text-muted">No trial groups yet. Create one below from the trial nights.</li>}
      </ul>

      {waiting.length > 0 && (
        <section className="space-y-2 border border-amber-400/50 p-5" aria-label="Interested — no trial yet">
          <h2 className="font-display text-xl font-semibold uppercase">Interested — no trial yet · {waiting.length}</h2>
          <p className="text-sm text-muted">Families who missed trials and said they’re still keen, with no trial booked. Invite them from the <Link href={href('/management/selections/trialists', { program, round: round?.id })} className="underline">Trialists</Link> page.</p>
          <ul className="text-sm">
            {waiting.map(({ e }) => <li key={e.id} data-waiting={nameOf(e)}>{nameOf(e)} · {groupLabel(e.playingBirthYear ?? e.birthYear ?? 0)} · {e.contact.firstName} {e.contact.lastName} · {e.contact.phone}</li>)}
          </ul>
        </section>
      )}

      {round && (
        <form action={saveGroupAction} className="panel max-w-3xl space-y-4 border border-line p-5" aria-label="New trial group">
          <h2 className="font-display text-2xl font-semibold uppercase">New trial group</h2>
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="round" value={round.id} />
          <label className="grid gap-1 text-sm">Name<input name="name" required placeholder="e.g. U10 Boys" className="min-h-10 border border-line bg-surface px-2" /></label>
          <fieldset className="text-sm">
            <legend className="mb-2">Trial nights in this group</legend>
            <div className="grid gap-2">
              {free.map((s) => <label key={s.id} className="flex items-center gap-2"><input type="checkbox" name="sessions" value={s.id} /> {night(s.start)} · {s.title} · {(s.birthYears ?? []).map((y) => groupLabel(y)).join(', ')}</label>)}
              {!free.length && <span className="text-muted">Every trial night is already in a group. Add nights on the Trial sessions tab.</span>}
            </div>
          </fieldset>
          <button className="min-h-11 bg-white px-5 text-xs font-semibold uppercase tracking-[0.15em] text-black">Create group</button>
        </form>
      )}
    </div>
  )
}
