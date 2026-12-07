import Link from 'next/link'
import type { Metadata } from 'next'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { localYmd } from '@/lib/time'
import { emailLayout } from '@/lib/email-templates'
import { smsBody } from '@/promotions/audience'
import { WEEKDAYS } from '@/academy/constants'
import { announcementAudience, approvedThisYear, draftContent, emailBlocks, termAnnouncement } from '@/academy/announcements'
import { lengthLabel, minutesBetween, slotsOfGroup } from '@/academy/terms/age-groups'
import { timeRange } from '@/academy/terms/slots'
import { loadCoaching, loadSetup, setupTermList, setupYears } from '@/academy/terms/term-setup-service'
import type { StepState } from '@/academy/terms/term-setup'
import type { AcademyCoach } from '@/payload-types'
import { AddGroup, CoachPicker, RemoveGroup } from '../academy/terms/SlotPanel'
import { GroupsTable } from './GroupsTable'
import { YearView } from './YearView'
import {
  addNoSessionAction, addSlotAction, copyAction, createProgramAction, openNowAction, removeNoSessionAction, removeSlotAction,
  reopenSlotAction, saveAnnouncementAction, saveDatesAction, saveGroupsAction, saveOpeningAction, switchPricingAction, updateSlotAction,
} from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Term setup', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black disabled:opacity-50'
const ghost = 'min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em] disabled:opacity-50'
const ymd = (iso?: string | null) => (iso ? localYmd(new Date(iso)) : '')
const hm = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Australia/Melbourne' }) : '')
const day = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' })
const coachIds = (v: (number | AcademyCoach)[] | null | undefined) => (v ?? []).map((c) => (typeof c === 'object' ? c.id : c))
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const GUIDE: { when: string; title: string; body: string; links: [string, string][] }[] = [
  { when: '8 weeks before', title: 'Set up the term', body: 'Dates, age groups and prices, training times and when bookings open — all on this page.', links: [] },
  { when: '6–4 weeks before', title: 'Coach availability', body: 'Coaches are reminded automatically at 2 weeks, 1 week, 3 days and 1 day before the deadline. The dashboard shows who hasn’t submitted.', links: [['Payments, cover & availability', '/management/academy']] },
  { when: '4 weeks before', title: 'Coaches and groups', body: 'Give each training time its coaches, and split big times into groups — step 4 on this page.', links: [['Academy terms board', '/management/academy/terms']] },
  { when: 'When bookings open', title: 'Tell families', body: 'The “bookings are open” email and text is written in step 5. Also: a promotion for returning families (with consent to marketing), or an everyday notice to a group or team.', links: [['Announcements', '/management/announcements'], ['Promotions', '/management/promotions'], ['Email a group', '/management/broadcast']] },
  { when: 'Each week', title: 'During the term', body: 'Coaches take attendance on their Training day screen. Watch the dashboard for cover needed, overdue payments, cancellations and messages.', links: [['Dashboard', '/management'], ['Bookings & cancellations', '/management/academy/bookings']] },
  { when: 'Week 6–8', title: 'Player reports', body: 'Start a report round with a due date. Coaches are reminded automatically. Review, return or approve, then release — families are emailed.', links: [['Player reports', '/management/reports']] },
  { when: 'End of term', title: 'Wrap up', body: 'Check the term’s money against Stripe and set up next term here.', links: [['Finance → Income', '/management/finance/income'], ['Activity log', '/management/activity']] },
]

function StepHead({ id, n, title, state }: { id: string; n: number; title: string; state: StepState }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h2 id={`${id}-h`} className="flex items-center gap-3 font-display text-2xl font-semibold uppercase">
        <span className={`grid h-9 w-9 shrink-0 place-items-center font-display text-lg ${state.done ? 'bg-emerald-500 text-black' : 'border border-line'}`} aria-hidden>{state.done ? '✓' : n}</span>
        {title}
      </h2>
      <p className="text-sm text-muted" data-step-state={state.done ? 'done' : 'todo'}>{state.done ? 'Done' : 'To do'} · {state.summary}</p>
    </div>
  )
}

function Issues({ list }: { list: string[] }) {
  if (!list.length) return null
  return <ul className="space-y-1 border-l-2 border-amber-400 pl-3 text-sm" data-issues>{list.map((x) => <li key={x}>{x}</li>)}</ul>
}

/** Management → Term setup: one page per Academy term — dates, age groups & prices, training times, opening. */
export default async function TermSetup({ searchParams }: { searchParams: Promise<{ term?: string; year?: string; done?: string; error?: string }> }) {
  await requireManagement('/management/guide')
  const sp = await searchParams
  const p = await payload()
  const now = new Date()
  const terms = await setupTermList(p, now)
  const years = setupYears(terms)
  const year = sp.year && /^\d{4}$/.test(sp.year) ? Number(sp.year) : null
  const chosen = year ? undefined : (terms.find((t) => String(t.id) === sp.term) ?? terms.find((t) => new Date(t.startDate) > now) ?? terms[0])
  const data = chosen ? await loadSetup(p, chosen.id, now) : null
  const coaching = data?.program ? await loadCoaching(p, data.term, data.program, data.slots) : null
  // The family announcement: the one saved for this term, or a draft of it
  const saved = data?.program ? await termAnnouncement(p, data.program.id) : null
  const announce = data?.program && data.program.pricingMode === 'age-groups'
    ? await (async () => {
        const program = data.program!
        const content = saved ?? { ...(await draftContent(p, program, 'open')) }
        return {
          saved,
          content: { subject: content.subject, message: content.message, smsText: content.smsText ?? '' },
          audience: await announcementAudience(p, { kind: 'open', program: program.id }),
          firstOfYear: !(await approvedThisYear(p, program)),
          html: emailLayout('academy', await emailBlocks(p, content, program, { firstName: 'Sam' }), { unsubscribeUrl: '#unsubscribe' }),
        }
      })()
    : null

  return (
    <div className="max-w-5xl space-y-8 pb-16">
      <header className="space-y-3">
        <h1 className="font-display text-4xl font-semibold uppercase tracking-tight">Term setup</h1>
        <p className="text-muted">Everything families need before they can book an Academy term, on one page. Each step shows a tick when it’s done.</p>
        {terms.length > 0 && (
          <nav aria-label="Terms" className="flex flex-wrap gap-2">
            {terms.map((t) => (
              <Link key={t.id} href={`/management/guide?term=${t.id}`} aria-current={t.id === chosen?.id ? 'page' : undefined} className={`border px-3 py-2 text-sm ${t.id === chosen?.id ? 'border-mgmt-tint font-semibold' : 'border-line'}`}>{t.name}</Link>
            ))}
            {years.map((y) => (
              <Link key={y} href={`/management/guide?year=${y}`} aria-current={y === year ? 'page' : undefined} className={`border px-3 py-2 text-sm ${y === year ? 'border-mgmt-tint font-semibold' : 'border-line'}`}>Whole year {y}</Link>
            ))}
            <Link href="/management/yearly-setup" className="px-3 py-2 text-sm underline">Next year’s terms →</Link>
          </nav>
        )}
      </header>
      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}

      {year ? <YearView year={year} now={now} /> : !data ? (
        <p className="border border-line p-5 text-sm">No school terms coming up. Add next year’s terms in <Link href="/management/yearly-setup" className="underline">Yearly setup</Link>.</p>
      ) : (() => {
        const { term, program, slots, groups, ranges, steps, suggestions, source, paid } = data
        const hidden = <><input type="hidden" name="term" value={term.id} />{program && <input type="hidden" name="program" value={program.id} />}</>
        const order = [['dates', 'Dates', steps.dates], ['groups', 'Age groups & prices', steps.groups], ['times', 'Training times', steps.times], ['coaches', 'Coaches', steps.coaches], ['open', 'Open bookings', steps.open]] as const
        const activeSlots = slots.filter((s) => s.active !== false)
        const groupLabel = (key?: string | null) => groups.find((g) => g.key === key)?.label ?? ''
        const isOpen = program?.status === 'open' || program?.status === 'full'
        const sentOrSending = saved?.status === 'sent' || saved?.status === 'sending'
        const when = saved?.status === 'scheduled' ? 'auto' : saved?.status === 'cancelled' ? 'none' : saved?.status === 'needs-approval' ? 'approve' : announce?.firstOfYear ? 'approve' : 'auto'
        const counts = saved?.sentCounts as { email?: { sent: number }; sms?: { sent: number }; finished?: boolean } | null | undefined
        const twoAWeek = (program?.perWeek ?? '1-2') !== '1'
        const needsTimes = groups.some((g) => !slotsOfGroup(slots, g).length)
        return (
          <>
            <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-label="Steps">
              {order.map(([id, title, st], i) => (
                <li key={id}><a href={`#${id}`} className={`flex items-center gap-2 border p-3 text-sm ${st.done ? 'border-emerald-500/50' : 'border-line'}`} data-step={id} data-done={st.done ? 'yes' : 'no'}><span aria-hidden>{st.done ? '✓' : i + 1}</span><span>{title}</span><span className="sr-only">{st.done ? ' — done' : ' — to do'}</span></a></li>
              ))}
            </ol>

            {/* 1. Dates */}
            <section id="dates" aria-labelledby="dates-h" className="space-y-4 border border-line p-5">
              <StepHead id="dates" n={1} title="Dates" state={steps.dates} />
              <form action={saveDatesAction} className="flex flex-wrap items-end gap-3" aria-label="Term dates">
                {hidden}
                <label className="grid gap-1 text-xs text-muted">First day<input type="date" name="start" required defaultValue={ymd(term.startDate)} className={input} /></label>
                <label className="grid gap-1 text-xs text-muted">Last day<input type="date" name="end" required defaultValue={ymd(term.endDate)} className={input} /></label>
                <label className="grid gap-1 text-xs text-muted">Coach availability due<input type="date" name="deadline" required defaultValue={ymd(term.availabilityDeadline)} className={input} /></label>
                <label className="grid gap-1 text-xs text-muted">at<input type="time" name="deadlineTime" defaultValue={hm(term.availabilityDeadline) || '20:00'} className={input} /></label>
                <button className={ghost}>Save dates</button>
              </form>
              {program ? (
                <div className="space-y-3">
                  <h3 className="font-semibold">No-session dates <span className="text-sm font-normal text-muted">· left out of session counts and prices</span></h3>
                  {(program.noSessionDates ?? []).length ? (
                    <ul className="divide-y divide-line border border-line text-sm" data-no-session>
                      {(program.noSessionDates ?? []).map((nsd) => (
                        <li key={nsd.date} className="flex items-center justify-between gap-3 px-3 py-2">
                          <span>{day(nsd.date)}{nsd.reason ? ` · ${nsd.reason}` : ''}{(nsd.groups ?? []).length ? <span className="text-muted"> · {(nsd.groups ?? []).join(', ')} only</span> : ''}</span>
                          <form action={removeNoSessionAction}>{hidden}<input type="hidden" name="date" value={ymd(nsd.date)} /><button className="text-xs underline" aria-label={`Remove ${nsd.reason || ymd(nsd.date)}`}>Remove</button></form>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted">None yet.</p>}
                  {suggestions.length > 0 && (
                    <div className="space-y-2 border border-amber-400/50 p-3" data-suggestions>
                      <p className="text-sm">Public holidays in this term:</p>
                      <ul className="flex flex-wrap gap-2">
                        {suggestions.map((h) => (
                          <li key={h.date}>
                            <form action={addNoSessionAction}>{hidden}<input type="hidden" name="date" value={h.date} /><input type="hidden" name="reason" value={h.name} /><button className={ghost} aria-label={`Add ${h.name}`}>+ {day(`${h.date}T12:00:00Z`)} · {h.name}{h.check ? ' (check the date)' : ''}</button></form>
                          </li>
                        ))}
                      </ul>
                      {suggestions.length > 1 && <form action={addNoSessionAction}>{hidden}{suggestions.map((h) => <span key={h.date}><input type="hidden" name="date" value={h.date} /><input type="hidden" name="reason" value={h.name} /></span>)}<button className="text-sm underline">Add all {suggestions.length}</button></form>}
                    </div>
                  )}
                  <form action={addNoSessionAction} className="flex flex-wrap items-end gap-2" aria-label="Add a no-session date">
                    {hidden}
                    <label className="grid gap-1 text-xs text-muted">Date<input type="date" name="date" required min={ymd(term.startDate)} max={ymd(term.endDate)} className={input} /></label>
                    <label className="grid gap-1 text-xs text-muted">Reason (families see it)<input name="reason" placeholder="e.g. Pitch closed" className={input} /></label>
                    <button className={ghost}>Add date</button>
                  </form>
                </div>
              ) : <p className="text-sm text-muted">No-session dates are added once the term program exists (step 2).</p>}
              <Issues list={steps.dates.issues.filter((x) => !x.includes('falls in the term'))} />
            </section>

            {/* 2. Age groups & prices */}
            <section id="groups" aria-labelledby="groups-h" className="space-y-4 border border-line p-5">
              <StepHead id="groups" n={2} title="Age groups & prices" state={steps.groups} />
              {!program ? (
                <form action={createProgramAction} className="space-y-2">{hidden}<p className="text-sm">{term.name} has no term program yet. It’s created as a draft, priced per session by age group — families can’t see it until bookings open.</p><button className={btn}>Create the term program</button></form>
              ) : program.pricingMode !== 'age-groups' ? (
                <form action={switchPricingAction} className="space-y-3" aria-label="Switch to age-group pricing">
                  {hidden}
                  <p className="text-sm">{program.title} uses the older pricing ({program.pricingMode === 'per-term' ? `$${program.termPrice ?? 400} a term` : `$${program.pricePerSession ?? 25} a session`}) and the older booking form. Switch it to per-session prices by age group to use the new booking page.</p>
                  <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" required className="mt-1" /> {paid ? `${paid} booking${paid === 1 ? ' keeps' : 's keep'} what ${paid === 1 ? 'it' : 'they'} paid; ` : ''}new bookings use the new prices.</label>
                  <button className={btn}>Switch to age-group pricing</button>
                </form>
              ) : (
                <>
                  {source && (groups.length === 0 || needsTimes) && (
                    <form action={copyAction} className="flex flex-wrap items-center gap-3 border border-line p-3" aria-label="Copy from another term">
                      {hidden}<input type="hidden" name="source" value={source.id} />
                      <p className="text-sm">{groups.length === 0 ? `Start from ${source.title}: its age groups, prices and training times${source.years ? `, everyone ${source.years === 1 ? 'a year' : `${source.years} years`} older` : ''}.` : `Copy training times from ${source.title} for the age groups that have none.`}</p>
                      <button className={ghost}>Copy from {source.title}</button>
                    </form>
                  )}
                  <form action={saveGroupsAction} className="space-y-3" aria-label="Age groups and prices">
                    {hidden}
                    <GroupsTable perWeek={program.perWeek ?? '1-2'} rows={groups.map((g) => ({ key: g.key, label: g.label, years: [...g.birthYears].sort().join(', '), price1: g.price1 == null ? '' : String(g.price1), price2: g.price2 == null ? '' : String(g.price2), one: ranges[g.key]?.one ?? null, two: ranges[g.key]?.two ?? null }))} />
                    <p className="text-xs text-muted">Players go in a group by year of birth. A term costs the price per session × the sessions on the days they choose (no-session dates left out). New prices only apply to new bookings.</p>
                    <button className={btn}>Save age groups & prices</button>
                  </form>
                </>
              )}
              <Issues list={steps.groups.issues.filter((x) => !x.includes('older pricing') && !x.includes('Create the term program'))} />
            </section>

            {/* 3. Training times */}
            <section id="times" aria-labelledby="times-h" className="space-y-4 border border-line p-5">
              <StepHead id="times" n={3} title="Training times" state={steps.times} />
              {!groups.length ? <p className="text-sm text-muted">Add the age groups first (step 2).</p> : (
                <div className="space-y-5">
                  {groups.map((g) => {
                    const mine = slots.filter((s) => s.ageGroup === g.key)
                    const last = mine.filter((s) => s.active !== false).at(-1)
                    return (
                      <div key={g.key} className="space-y-2" data-times-group={g.label}>
                        <h3 className="font-semibold">{g.label} <span className="text-sm font-normal text-muted">· born {[...g.birthYears].sort().join(' & ')}{ranges[g.key]?.days.length ? ` · ${ranges[g.key].days.map((d) => d.slice(0, 3)).join(', ')}` : ''}</span></h3>
                        {mine.map((s) => (
                          <div key={s.id} className={`flex flex-wrap items-end gap-2 ${s.active === false ? 'opacity-60' : ''}`} data-slot={`${g.label} ${s.weekday} ${s.startTime}`}>
                            <form action={updateSlotAction} className="flex flex-wrap items-end gap-2" aria-label={`${g.label} ${s.weekday} ${s.startTime}`}>
                              {hidden}<input type="hidden" name="slot" value={s.id} /><input type="hidden" name="ageGroup" value={g.key} />
                              <label className="grid gap-1 text-xs text-muted">Day<select name="weekday" defaultValue={s.weekday} className={input}>{WEEKDAYS.map((d) => <option key={d}>{d}</option>)}</select></label>
                              <label className="grid gap-1 text-xs text-muted">Start<input type="time" name="start" defaultValue={s.startTime} className={input} /></label>
                              <label className="grid gap-1 text-xs text-muted">Finish<input type="time" name="end" defaultValue={s.endTime} className={input} /></label>
                              <label className="grid gap-1 text-xs text-muted">Places<input type="number" name="capacity" min={1} max={200} defaultValue={s.capacity ?? ''} placeholder="no limit" className={`${input} w-28`} /></label>
                              <span className="min-h-10 self-end pb-3 text-xs text-muted">{lengthLabel(minutesBetween(s.startTime, s.endTime))}</span>
                              <button className={ghost}>Save</button>
                            </form>
                            {s.active === false ? (
                              <form action={reopenSlotAction}>{hidden}<input type="hidden" name="slot" value={s.id} /><span className="mr-2 text-xs">Not taking bookings</span><button className="text-xs underline">Take bookings again</button></form>
                            ) : (
                              <form action={removeSlotAction}>{hidden}<input type="hidden" name="slot" value={s.id} /><button className="min-h-10 text-xs underline" aria-label={`Remove ${g.label} ${s.weekday} ${s.startTime}`}>Remove</button></form>
                            )}
                          </div>
                        ))}
                        <form action={addSlotAction} className="flex flex-wrap items-end gap-2 border-t border-dashed border-line pt-2" aria-label={`Add a training time for ${g.label}`}>
                          {hidden}<input type="hidden" name="ageGroup" value={g.key} />
                          <label className="grid gap-1 text-xs text-muted">Day<select name="weekday" required defaultValue="" className={input}><option value="" disabled>Choose…</option>{WEEKDAYS.map((d) => <option key={d}>{d}</option>)}</select></label>
                          <label className="grid gap-1 text-xs text-muted">Start<input type="time" name="start" required defaultValue={last?.startTime ?? ''} className={input} /></label>
                          <label className="grid gap-1 text-xs text-muted">Finish<input type="time" name="end" required defaultValue={last?.endTime ?? ''} className={input} /></label>
                          <label className="grid gap-1 text-xs text-muted">Places<input type="number" name="capacity" min={1} max={200} defaultValue={last?.capacity ?? ''} placeholder="no limit" className={`${input} w-28`} /></label>
                          <button className={ghost}>+ Add time</button>
                        </form>
                      </div>
                    )
                  })}
                  <p className="text-xs text-muted">{twoAWeek ? '2 a week is booked as Mon & Wed or Tue & Thu, so a group needs both days of a pair to offer it. ' : ''}Coaches and groups for each time are in step 4.</p>
                </div>
              )}
              <Issues list={groups.length ? steps.times.issues : []} />
            </section>

            {/* 4. Coaches */}
            <section id="coaches" aria-labelledby="coaches-h" className="space-y-4 border border-line p-5">
              <StepHead id="coaches" n={4} title="Coaches" state={steps.coaches} />
              {!program || !coaching || !activeSlots.length ? <p className="text-sm text-muted">Add the training times first (step 3).</p> : (
                <div className="space-y-4">
                  <p className="text-sm text-muted" data-availability>{plural(coaching.submitted, 'coach has', 'coaches have')} given their availability for {term.name}{term.availabilityDeadline ? ` (due ${formatDate(term.availabilityDeadline, { weekday: 'short', day: 'numeric', month: 'short' })})` : ''}. <Link href="/management/academy" className="underline">Who hasn’t →</Link></p>
                  {!coaching.coaches.length && <p className="text-sm text-amber-300">No active coaches yet — add them in the admin (Academy coaches).</p>}
                  {activeSlots.map((s) => {
                    const name = `${groupLabel(s.ageGroup)} ${s.weekday} ${s.startTime}`.trim()
                    const booked = coaching.booked.get(String(s.id)) ?? 0
                    return (
                      <div key={s.id} className="space-y-3 border border-line p-3" data-coach-slot={name}>
                        <p className="font-semibold">{groupLabel(s.ageGroup) || 'Training'} · {s.weekday} {timeRange(s)} <span className="text-sm font-normal text-muted">· {booked} booked{s.capacity ? ` of ${s.capacity}` : ''}</span></p>
                        <CoachPicker slot={s.id} coaches={coaching.coaches} chosen={coachIds(s.coaches as never)} clashes={coaching.clashes.get(String(s.id)) ?? []} />
                        {(s.groups ?? []).map((g) => (
                          <div key={g.id} className="ml-2 space-y-1 border-l-2 border-line pl-3" data-coach-group={g.name}>
                            <div className="flex flex-wrap items-center gap-3 text-sm"><span className="font-semibold">{g.name}</span><span className="text-muted">{plural(coaching.booked.get(`${s.id}:${g.id}`) ?? 0, 'player')}</span><RemoveGroup slot={s.id} groupId={g.id!} /></div>
                            <CoachPicker slot={s.id} groupId={g.id!} coaches={coaching.coaches} chosen={coachIds(g.coaches as never)} clashes={coaching.clashes.get(`${s.id}:${g.id}`) ?? []} />
                          </div>
                        ))}
                        <AddGroup slot={s.id} />
                      </div>
                    )
                  })}
                  <p className="text-xs text-muted">A time is covered by a coach for the whole time, or a coach for every group in it. Put players into groups on the <Link href={`/management/academy/terms?program=${program.id}`} className="underline">Academy terms board</Link>.</p>
                </div>
              )}
              <Issues list={activeSlots.length ? steps.coaches.issues : []} />
            </section>

            {/* 5. Open bookings */}
            <section id="open" aria-labelledby="open-h" className="space-y-4 border border-line p-5">
              <StepHead id="open" n={5} title="Open bookings" state={steps.open} />
              {!program ? <p className="text-sm text-muted">Create the term program first (step 2).</p> : (
                <div className="space-y-4">
                  <p className="text-sm" data-open-status>
                    {program.status === 'open' || program.status === 'full' ? 'Families can book now.' : program.autoOpen !== false && program.opensAt ? (new Date(program.opensAt) > now ? `Bookings open by themselves on ${formatDate(program.opensAt, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}.` : 'Opening now — the next check opens it.') : 'Not open, and no opening date set.'}
                  </p>
                  {program.status !== 'open' && program.status !== 'full' && (
                    <form action={saveOpeningAction} className="flex flex-wrap items-end gap-3" aria-label="When bookings open">
                      {hidden}
                      <label className="grid gap-1 text-xs text-muted">Open on<input type="date" name="date" defaultValue={ymd(program.opensAt)} className={input} /></label>
                      <label className="grid gap-1 text-xs text-muted">at<input type="time" name="time" defaultValue={hm(program.opensAt) || '09:00'} className={input} /></label>
                      <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="auto" defaultChecked={program.autoOpen !== false} /> Open automatically</label>
                      <button className={ghost}>Save</button>
                    </form>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    {program.status === 'open' || program.status === 'full' ? (
                      <form action={openNowAction}>{hidden}<button className={ghost}>Close bookings</button></form>
                    ) : (
                      <form action={openNowAction}>{hidden}<input type="hidden" name="open" value="on" /><button className={btn} disabled={program.pricingMode !== 'age-groups'}>Open bookings now</button></form>
                    )}
                    <Link href={`/academy/book?term=${program.slug}`} className="text-sm underline" target="_blank">See what families see →</Link>
                  </div>
                  {!(steps.groups.done && steps.times.done) && program.status !== 'open' && <p className="text-sm text-amber-300">Steps 2 and 3 aren’t finished — families would see missing prices or times.</p>}

                  <div id="announce" className="space-y-3 border-t border-line pt-4" data-announce={saved?.status ?? 'none'}>
                    <h3 className="font-semibold">Tell families</h3>
                    {!announce ? <p className="text-sm text-muted">Switch to age-group pricing (step 2) to write the announcement here. Older terms’ announcements are on <Link href="/management/announcements" className="underline">Announcements</Link>.</p> : sentOrSending ? (
                      <p className="text-sm" data-announce-sent>{saved?.status === 'sending' ? 'Sending now' : `Sent ${saved?.sentAt ? formatDate(saved.sentAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}`}{counts ? `: ${plural(counts.email?.sent ?? 0, 'email')} and ${plural(counts.sms?.sent ?? 0, 'text')}` : ''}. Families who haven’t booked get a reminder a week later. <Link href={`/management/announcements/${saved?.id}`} className="underline">See it →</Link></p>
                    ) : (
                      <>
                        <p className="text-sm" data-announce-status>
                          {saved?.status === 'scheduled' ? (isOpen ? 'Sending to families shortly.' : 'Ready — it goes to families when bookings open.') : saved?.status === 'needs-approval' ? <>Waiting for your approval on <Link href={`/management/announcements/${saved.id}`} className="underline">Announcements</Link>.</> : saved?.status === 'cancelled' ? 'No announcement for this term.' : 'Not saved yet — below is a draft you can change.'}
                          {' '}It {saved?.status === 'cancelled' ? 'would go' : 'goes'} to the {plural(announce.audience.ids.length, 'family', 'families')} opted in to marketing ({announce.audience.email} by email, {announce.audience.sms} by text).
                        </p>
                        <form action={saveAnnouncementAction} className="space-y-3" aria-label="Announcement to families">
                          {hidden}
                          <label className="grid gap-1 text-xs text-muted">Subject<input name="subject" defaultValue={announce.content.subject} maxLength={200} className={`${input} w-full`} /></label>
                          <label className="grid gap-1 text-xs text-muted">Email message<textarea name="message" rows={6} defaultValue={announce.content.message} maxLength={4000} className={`${input} w-full py-2`} /></label>
                          <label className="grid gap-1 text-xs text-muted">Text message<textarea name="smsText" rows={2} defaultValue={announce.content.smsText} maxLength={300} className={`${input} w-full py-2`} /></label>
                          <p className="text-xs text-muted">The email adds the start date, each age group’s prices, where, and a “Register now” button to the booking page. The text ends “– Foundation Academy. Reply STOP to opt out”.</p>
                          <fieldset className="space-y-1 text-sm">
                            <legend className="text-xs text-muted">When it goes</legend>
                            <label className="flex items-center gap-2"><input type="radio" name="when" value="auto" defaultChecked={when === 'auto'} /> {isOpen ? 'Send it now' : 'Send automatically when bookings open'}</label>
                            <label className="flex items-center gap-2"><input type="radio" name="when" value="approve" defaultChecked={when === 'approve'} /> Wait for my approval (on Announcements)</label>
                            <label className="flex items-center gap-2"><input type="radio" name="when" value="none" defaultChecked={when === 'none'} /> Don’t send one for this term</label>
                          </fieldset>
                          {announce.firstOfYear && <p className="text-xs text-amber-300">This is the first announcement of the year — check the preview below before choosing automatic.</p>}
                          <button className={ghost}>Save announcement</button>
                        </form>
                        <details className="border border-line p-3">
                          <summary className="cursor-pointer text-sm">Preview the email and text</summary>
                          <iframe title="Email preview" srcDoc={announce.html} className="mt-3 h-[34rem] w-full border border-line bg-white" />
                          <p className="mt-3 border border-line p-3 text-sm" data-sms-preview>{announce.content.smsText ? smsBody(announce.content.smsText, 'Foundation Academy') : '(no text message)'}</p>
                        </details>
                      </>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )
      })()}

      <details className="border border-line p-5">
        <summary className="cursor-pointer font-display text-xl font-semibold uppercase">How to run a term</summary>
        <ol className="mt-4 space-y-3">
          {GUIDE.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center bg-white text-sm font-semibold text-black">{i + 1}</span>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted">{s.when}</p>
                <p className="font-semibold">{s.title}</p>
                <p className="text-sm">{s.body}</p>
                {s.links.length > 0 && <p className="mt-1 flex flex-wrap gap-x-4 text-sm">{s.links.map(([label, href]) => <Link key={href} href={href} className="underline">{label} →</Link>)}</p>}
              </div>
            </li>
          ))}
        </ol>
      </details>
    </div>
  )
}
