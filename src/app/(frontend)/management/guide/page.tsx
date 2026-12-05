import Link from 'next/link'
import type { Metadata } from 'next'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { localYmd } from '@/lib/time'
import { WEEKDAYS } from '@/academy/constants'
import { lengthLabel, minutesBetween, slotsOfGroup } from '@/academy/terms/age-groups'
import { loadSetup, setupTermList } from '@/academy/terms/term-setup-service'
import type { StepState } from '@/academy/terms/term-setup'
import { GroupsTable } from './GroupsTable'
import {
  addNoSessionAction, addSlotAction, copyAction, createProgramAction, openNowAction, removeNoSessionAction, removeSlotAction,
  reopenSlotAction, saveDatesAction, saveGroupsAction, saveOpeningAction, switchPricingAction, updateSlotAction,
} from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Term setup', robots: { index: false } }

const input = 'min-h-10 border border-line bg-surface px-2 text-sm'
const btn = 'min-h-10 bg-white px-4 text-xs font-semibold uppercase tracking-[0.12em] text-black disabled:opacity-50'
const ghost = 'min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em] disabled:opacity-50'
const ymd = (iso?: string | null) => (iso ? localYmd(new Date(iso)) : '')
const hm = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Australia/Melbourne' }) : '')
const day = (iso: string) => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' })

const GUIDE: { when: string; title: string; body: string; links: [string, string][] }[] = [
  { when: '8 weeks before', title: 'Set up the term', body: 'Dates, age groups and prices, training times and when bookings open — all on this page.', links: [] },
  { when: '6–4 weeks before', title: 'Coach availability', body: 'Coaches are reminded automatically at 2 weeks, 1 week, 3 days and 1 day before the deadline. The dashboard shows who hasn’t submitted.', links: [['Payments, cover & availability', '/management/academy']] },
  { when: '4 weeks before', title: 'Coaches and groups', body: 'Give each training time its coaches, and split big times into groups.', links: [['Academy terms board', '/management/academy/terms']] },
  { when: 'Optional', title: 'Tell families', body: 'A promotion for returning families (with consent to marketing), or an everyday notice to a group or team.', links: [['Promotions', '/management/promotions'], ['Email a group', '/management/broadcast']] },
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
export default async function TermSetup({ searchParams }: { searchParams: Promise<{ term?: string; done?: string; error?: string }> }) {
  await requireManagement('/management/guide')
  const sp = await searchParams
  const p = await payload()
  const now = new Date()
  const terms = await setupTermList(p, now)
  const chosen = terms.find((t) => String(t.id) === sp.term) ?? terms.find((t) => new Date(t.startDate) > now) ?? terms[0]
  const data = chosen ? await loadSetup(p, chosen.id, now) : null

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
            <Link href="/management/yearly-setup" className="px-3 py-2 text-sm underline">Next year’s terms →</Link>
          </nav>
        )}
      </header>
      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}

      {!data ? (
        <p className="border border-line p-5 text-sm">No school terms coming up. Add next year’s terms in <Link href="/management/yearly-setup" className="underline">Yearly setup</Link>.</p>
      ) : (() => {
        const { term, program, slots, groups, ranges, steps, suggestions, source, paid } = data
        const hidden = <><input type="hidden" name="term" value={term.id} />{program && <input type="hidden" name="program" value={program.id} />}</>
        const order = [['dates', 'Dates', steps.dates], ['groups', 'Age groups & prices', steps.groups], ['times', 'Training times', steps.times], ['open', 'Open bookings', steps.open]] as const
        const twoAWeek = (program?.perWeek ?? '1-2') !== '1'
        const needsTimes = groups.some((g) => !slotsOfGroup(slots, g).length)
        return (
          <>
            <ol className="grid gap-2 sm:grid-cols-4" aria-label="Steps">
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
                  <p className="text-xs text-muted">{twoAWeek ? '2 a week is booked as Mon & Wed or Tue & Thu, so a group needs both days of a pair to offer it. ' : ''}Coaches and groups for each time are on the <Link href="/management/academy/terms" className="underline">Academy terms board</Link>.</p>
                </div>
              )}
              <Issues list={groups.length ? steps.times.issues : []} />
            </section>

            {/* 4. Open bookings */}
            <section id="open" aria-labelledby="open-h" className="space-y-4 border border-line p-5">
              <StepHead id="open" n={4} title="Open bookings" state={steps.open} />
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
                  <p className="text-xs text-muted">Opening sends the “registrations are open” announcement (the year’s first one waits for approval in Promotions).</p>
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
