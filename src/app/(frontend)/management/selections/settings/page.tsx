import type { Metadata } from 'next'
import { requireManagement } from '@/lib/management'
import { loadSelection } from '@/selections/board-data'
import { trialSettings } from '@/selections/trial-group-service'
import { SelectionsNav, Flash } from '../_shared/Nav'
import { href, selectionContext, type Search } from '../_shared/ctx'
import { settingsAction } from '../groups/actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Trial settings', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
const REMINDERS = [
  { key: 'done', label: 'Trials are done (selection due …, families told …)' },
  { key: 'meeting-set', label: 'Set the coaches’ selection meeting (24 hours after trials, if no meeting set)' },
  { key: 'meeting-eve', label: 'Coaches’ meeting tomorrow' },
  { key: 'due-2', label: 'Selection due in 2 days' },
  { key: 'due-0', label: 'Selection due tonight' },
  { key: 'overdue', label: 'Overdue (each morning until complete)' },
  { key: 'x-day', label: 'Decision day — outcomes haven’t gone out (morning and afternoon)' },
]

/** Deadline rule, send times, reminders and the after-trial email templates. */
export default async function TrialSettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireManagement('/management/selections/settings')
  const sp = await searchParams
  const { p, program, rounds, round, age } = await selectionContext(sp)
  const data = round ? await loadSelection(p, round) : null
  const s = await trialSettings(p)
  const { docs: pdfs } = await p.find({ collection: 'documents', sort: '-createdAt', limit: 100, depth: 0, overrideAccess: true, pagination: false })
  const current = pdfs.find((d) => d.id === s.booklet)
  const back = href('/management/selections/settings', { program, round: round?.id })
  const t = s.templates
  return (
    <div className="space-y-6">
      <SelectionsNav active="settings" program={program} rounds={rounds} round={round} age={age} ages={data?.ages ?? []} queued={(data?.entries ?? []).filter((e) => e.outcomeQueued).length} title="Trial settings" intro="When selection is due, when families hear, the reminders Management gets, and the emails families get after trials." />
      <Flash done={sp.done} error={sp.error} />
      <form action={settingsAction} className="max-w-4xl space-y-8" aria-label="Trial settings">
        <input type="hidden" name="back" value={back} />
        <section className="space-y-3 border border-line p-5">
          <h2 className="font-display text-xl font-semibold uppercase">Deadline and send times</h2>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="grid gap-1">Selection due within __ days of the first trial<input type="number" name="selectionDays" min={1} max={28} defaultValue={s.selectionDays} className={input} /></label>
            <label className="grid gap-1">Outcomes go on the decision date at<input type="time" name="outcomeTime" defaultValue={s.outcomeTime} className={input} /></label>
            <label className="grid gap-1">After-trial emails go at (hour)<input type="number" name="emailHour" min={0} max={23} defaultValue={s.emailHour} className={input} /></label>
            <label className="grid gap-1">…or hours after attendance is complete, if later<input type="number" name="emailDelayHours" min={0} max={24} defaultValue={s.emailDelayHours} className={input} /></label>
          </div>
          <p className="text-xs text-muted">With 7 days, Tuesday + Thursday trials are due the following Monday 11:59pm and families hear on Tuesday.</p>
        </section>
        <section className="space-y-3 border border-line p-5">
          <h2 className="font-display text-xl font-semibold uppercase">Reminders to Management</h2>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="grid gap-1">Reminder time<input type="time" name="reminderTime" defaultValue={s.reminderTime} className={input} /></label>
            <label className="grid gap-1">Decision-day second alert<input type="time" name="xAfternoonTime" defaultValue={s.xAfternoonTime} className={input} /></label>
          </div>
          <div className="grid gap-2 text-sm">
            {REMINDERS.map((r) => <label key={r.key} className="flex items-center gap-2"><input type="checkbox" name={`on-${r.key}`} defaultChecked={!s.remindersOff.includes(r.key)} /> {r.label}</label>)}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="coachesSeeContacts" defaultChecked={s.coachesSeeContacts} /> Coaches with access to selection can see parent contact details</label>
        </section>
        <section className="space-y-3 border border-line p-5" aria-label="Program booklet" data-booklet-settings>
          <h2 className="font-display text-xl font-semibold uppercase">Program booklet</h2>
          <p className="text-sm text-muted">Attached to every <strong>Successful</strong> outcome email, with the sentence below and a link to open it. Upload the PDF in <a href="/admin/collections/documents/create" target="_blank" rel="noreferrer" className="underline">Admin → Documents (PDF)</a>, then choose it here.</p>
          <label className="grid max-w-xl gap-1 text-sm">Booklet
            <select name="booklet" defaultValue={s.booklet ?? ''} className={input}>
              <option value="">No booklet</option>
              {pdfs.map((d) => <option key={d.id} value={d.id}>{d.title}{d.filesize ? ` (${(d.filesize / 1024 / 1024).toFixed(1)} MB)` : ''}</option>)}
            </select>
          </label>
          {current?.url && <p className="text-xs"><a href={current.url} target="_blank" rel="noreferrer" className="underline" data-booklet-current>Open {current.title}</a>{(current.filesize ?? 0) > 15 * 1024 * 1024 ? <span className="text-amber-300"> — over 15 MB, so it’s linked rather than attached. A smaller PDF can be attached.</span> : null}</p>}
          <label className="grid gap-1 text-sm">Sentence in the Successful email<textarea name="bookletNote" rows={3} defaultValue={s.bookletNote} className={`${input} py-2`} /></label>
        </section>
        <section className="space-y-3 border border-line p-5">
          <h2 className="font-display text-xl font-semibold uppercase">After-trial emails</h2>
          <p className="text-xs text-muted">Merge fields: {'{{parent_first_name}} {{player_names}} {{group_name}} {{decision_date}} {{club_phone}}'}. In the “did not attend” email, {'{{buttons}}'} is where the Yes / No buttons go. **bold**. Blank line = new paragraph.</p>
          <label className="grid gap-1 text-sm">Attended — subject<input name="attendedSubject" defaultValue={t.attendedSubject} className={input} /></label>
          <label className="grid gap-1 text-sm">Attended — message<textarea name="attendedBody" rows={14} defaultValue={t.attendedBody} className={`${input} py-2`} /></label>
          <label className="grid gap-1 text-sm">Did not attend — subject<input name="missedSubject" defaultValue={t.missedSubject} className={input} /></label>
          <label className="grid gap-1 text-sm">Did not attend — message<textarea name="missedBody" rows={10} defaultValue={t.missedBody} className={`${input} py-2`} /></label>
          <label className="grid gap-1 text-sm">Reminder (5 days later) — subject<input name="missedReminderSubject" defaultValue={t.missedReminderSubject} className={input} /></label>
          <label className="grid gap-1 text-sm">Reminder — first line<input name="missedReminderFirstLine" defaultValue={t.missedReminderFirstLine} className={input} /></label>
        </section>
        <button className="min-h-11 bg-white px-6 text-xs font-semibold uppercase tracking-[0.15em] text-black">Save settings</button>
      </form>
    </div>
  )
}
