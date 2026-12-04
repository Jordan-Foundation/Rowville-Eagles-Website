'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import type { FlowData } from '@/academy/terms/book-flow'
import type { FlowYear } from '@/academy/terms/year-flow'
import type { DayOption, GroupOption, SlotOption } from '@/academy/terms/booking-options'
import { PolicyLink } from '@/components/PolicyLink'
import { bookFlow, type FlowChild, type FlowResult } from './actions'

type Open = Extract<FlowData, { state: 'open' }>
type Step = 'who' | 'perWeek' | 'days' | 'time' | 'review'
type Draft = {
  kidId: number | null
  birthYear: number | null
  perWeek: 1 | 2 | null
  days: string[]
  slotIds: Record<string, number>
  firstName: string
  lastName: string
  dob: string
  medical: string
  emergencyName: string
  emergencyPhone: string
  photoConsent: boolean
  waitlist: boolean
  /** Full year: 2 a week in Terms 1 & 4 (these are the Term 1 days), 1 a week in Terms 2 & 3 */
  fullYear: boolean
}
const blank = (): Draft => ({ kidId: null, birthYear: null, perWeek: null, days: [], slotIds: {}, firstName: '', lastName: '', dob: '', medical: '', emergencyName: '', emergencyPhone: '', photoConsent: false, waitlist: false, fullYear: false })

const aud = (n: number) => n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: n % 1 ? 2 : 0 })
const fmt = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-AU', { ...o, timeZone: 'UTC' })
/** "Mon 8 Mar" (no comma — these go in comma-separated lists) */
const short = (ymd: string) => `${fmt(ymd, { weekday: 'short' })} ${fmt(ymd, { day: 'numeric', month: 'short' })}`
const longDay = (ymd: string) => `${fmt(ymd, { weekday: 'short' })} ${fmt(ymd, { day: 'numeric', month: 'long' })}`
const DAY_SHORT: Record<string, string> = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' }
const STORE = 'academy-book-draft'

const card =
  'block w-full rounded-sm border border-line bg-surface-2 p-5 text-left transition hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:border-ink aria-pressed:ring-1 aria-pressed:ring-ink disabled:cursor-not-allowed disabled:opacity-60'
const primary =
  'w-full rounded-none bg-accent px-6 py-4 font-semibold uppercase tracking-[0.18em] text-accent-ink transition hover:brightness-110 disabled:opacity-50'
const input = 'mt-1 w-full rounded-sm border border-line bg-surface px-3 py-2.5 text-base'

/** The training time picked for a day (the only one, or the family's choice). */
const slotFor = (g: GroupOption, d: Draft, day: string): SlotOption | null => {
  const opts = g.days.find((x) => x.weekday === day)?.slots.filter((s) => !s.full) ?? []
  return opts.length === 1 ? opts[0] : (opts.find((s) => s.id === d.slotIds[day]) ?? null)
}
const chosenSlots = (g: GroupOption, d: Draft) => d.days.map((day) => slotFor(g, d, day)).filter(Boolean) as SlotOption[]
const priceFor = (g: GroupOption, n: 1 | 2) => (n === 2 ? (g.price2 ?? g.price1) : g.price1) ?? 0
const r2 = (n: number) => Math.round(n * 100) / 100
/** Term 1 (or the whole year) for this child's choices. */
const quote = (g: GroupOption, d: Draft, fy?: FlowYear | null) => {
  const slots = chosenSlots(g, d)
  const per = priceFor(g, (d.perWeek ?? 1) as 1 | 2)
  const count = slots.reduce((n, s) => n + s.left, 0)
  const term = r2(per * count)
  const later = d.fullYear ? (fy?.groups[g.key] ?? null) : null
  if (!later || !fy) return { per, count, total: term, slots, year: null }
  const sum = r2(term + later.reduce((n, c) => n + c.amount, 0))
  const total = r2(sum * (1 - fy.pct / 100))
  return { per, count, total, slots, year: { term, later, sum, saving: r2(sum - total), pct: fy.pct } }
}
/** The year price range for the card (Term 1 depends on the pair). */
const yearRange = (g: GroupOption, fy: FlowYear) => {
  const later = fy.groups[g.key]
  const r = range(g, 2)
  if (!later || !r) return null
  const rest = later.reduce((n, c) => n + c.amount, 0)
  const at = (n: number) => r2((r.per * n + rest) * (1 - fy.pct / 100))
  return { lo: at(r.lo), hi: at(r.hi), saving: r2((r.per * r.hi + rest) * (fy.pct / 100)) }
}
/** Lowest and highest term totals for 1 or 2 a week (days can differ when a no-session date falls on one). */
const range = (g: GroupOption, n: 1 | 2) => {
  const sets: SlotOption[][] =
    n === 1
      ? g.days.map((d) => d.slots.filter((s) => s.bookable)).filter((x) => x.length).map((x) => [x[0]])
      : g.pairs.map(([a, b]) => [g.days.find((d) => d.weekday === a)!.slots[0], g.days.find((d) => d.weekday === b)!.slots[0]])
  const counts = sets.map((set) => set.reduce((c, s) => c + s.left, 0))
  if (!counts.length) return null
  const lo = Math.min(...counts)
  const hi = Math.max(...counts)
  return { lo, hi, per: priceFor(g, n) }
}

export function BookFlow({ data, preview = false, contactHref }: { data: Open; preview?: boolean; contactHref: string }) {
  const { options, term } = data
  const kids = data.kids
  const [basket, setBasket] = useState<Draft[]>([])
  const [d, setD] = useState<Draft>(blank)
  const [step, setStep] = useState<Step>('who')
  const [contact, setContact] = useState(data.contact ?? { firstName: '', lastName: '', email: '', phone: '' })
  const [agree, setAgree] = useState(false)
  const [referral, setReferral] = useState('')
  const [error, setError] = useState<FlowResult | null>(null)
  const [pending, start] = useTransition()
  const [done, setDone] = useState<Extract<FlowResult, { waitlisted: unknown }> | null>(null)

  // Signed in with one child: skip "Who is it for?"
  useEffect(() => {
    const bookable = kids.filter((k) => !k.booked && k.birthYear)
    if (kids.length === 1 && bookable.length === 1 && !basket.length && step === 'who' && d.kidId === null) pickKid(bookable[0].id)
    // Guest who was sent to log in: their choices come back
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE) ?? 'null')
      if (saved?.term === term.id && saved.draft) {
        setBasket(saved.basket ?? [])
        setD(saved.draft)
        setStep(saved.step ?? 'review')
        sessionStorage.removeItem(STORE)
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Each step starts at the top (on phones the cards are below the fold), with focus on its heading
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    const top = document.querySelector('[data-flow-step]')
    if (top) window.scrollTo({ top: Math.max(0, top.getBoundingClientRect().top + window.scrollY - 96) })
    document.querySelector<HTMLElement>('[data-flow-step] h2')?.focus({ preventScroll: true })
  }, [step])

  const group = d.birthYear ?(options.groups.find((g) => g.birthYears.includes(d.birthYear!)) ?? null) : null
  const kid = d.kidId ? kids.find((k) => k.id === d.kidId) : null
  const update = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))

  function pickKid(id: number) {
    const k = kids.find((x) => x.id === id)!
    setD({ ...blank(), kidId: id, birthYear: k.birthYear, firstName: k.firstName, lastName: k.lastName, dob: k.dob, medical: k.medical, emergencyName: k.emergencyName, emergencyPhone: k.emergencyPhone, photoConsent: k.photoConsent })
    setError(null)
    setStep('perWeek')
  }
  function pickYear(y: number) {
    setD((x) => ({ ...blank(), firstName: x.firstName, lastName: x.lastName, dob: x.dob && Number(x.dob.slice(0, 4)) === y ? x.dob : '', medical: x.medical, emergencyName: x.emergencyName, emergencyPhone: x.emergencyPhone, photoConsent: x.photoConsent, birthYear: y }))
    setError(null)
    setStep('perWeek')
  }
  function pickPerWeek(choice: 1 | 2 | 'year') {
    if (!group) return
    const n = choice === 'year' ? 2 : choice
    // Only one pair for this group: pre-selected
    const days = n === 2 && group.pairs.length === 1 ? [...group.pairs[0]] : []
    update({ perWeek: n, days, slotIds: {}, waitlist: false, fullYear: choice === 'year' })
    setStep('days')
  }
  const needsTime = (g: GroupOption, days: string[]) => days.some((day) => (g.days.find((x) => x.weekday === day)?.slots.filter((s) => !s.full).length ?? 0) > 1)
  function continueDays(days: string[]) {
    update({ days, waitlist: false })
    setStep(group && needsTime(group, days) ? 'time' : 'review')
  }
  function joinWaitlist(days: string[]) {
    const slotIds = Object.fromEntries(days.map((day) => [day, group!.days.find((x) => x.weekday === day)!.slots[0].id]))
    update({ days, slotIds, waitlist: true })
    setStep('review')
  }
  function addAnother() {
    setBasket((b) => [...b, d])
    setD(blank())
    setStep('who')
  }
  const back = () => {
    setError(null)
    if (step === 'review') setStep(d.waitlist ? 'days' : group && needsTime(group, d.days) ? 'time' : 'days')
    else if (step === 'time') setStep('days')
    else if (step === 'days') setStep('perWeek')
    else if (step === 'perWeek') {
      if (kids.length === 1 && !basket.length && data.signedIn) return
      setStep('who')
    } else if (basket.length) {
      // Back from a new sibling: re-open the last child
      setD(basket[basket.length - 1])
      setBasket((b) => b.slice(0, -1))
      setStep('review')
    }
  }

  const everyone = step === 'review' && !d.waitlist ? [...basket, d] : basket
  const totals = everyone.map((x) => {
    const g = options.groups.find((gg) => gg.birthYears.includes(x.birthYear ?? 0))
    return g ? quote(g, x, data.fullYear).total : 0
  })
  const grand = Math.round(totals.reduce((a, b) => a + b, 0) * 100) / 100
  const steps: Step[] = group && d.days.length && needsTime(group, d.days) ? ['who', 'perWeek', 'days', 'time', 'review'] : ['who', 'perWeek', 'days', 'review']
  const n = Math.max(0, steps.indexOf(step))

  function submit() {
    setError(null)
    const list = d.waitlist ? [d] : [...basket, d]
    // Guests: the date of birth must be in the year they picked
    for (const [i, x] of list.entries()) {
      if (x.dob && Number(x.dob.slice(0, 4)) !== x.birthYear) {
        if (i === list.length - 1) {
          setError({ error: `${x.firstName || 'Your child'}’s date of birth is in ${x.dob.slice(0, 4)}, not ${x.birthYear} — please choose again.`, code: 'year' })
          setD({ ...x, birthYear: Number(x.dob.slice(0, 4)), perWeek: null, days: [], slotIds: {} })
          setStep('perWeek')
          return
        }
      }
    }
    const children: FlowChild[] = list.map((x) => {
      const g = options.groups.find((gg) => gg.birthYears.includes(x.birthYear ?? 0))!
      return {
        participantId: x.kidId,
        firstName: x.firstName,
        lastName: x.lastName,
        dob: x.dob,
        birthYear: x.birthYear!,
        slotIds: x.waitlist ? Object.values(x.slotIds) : chosenSlots(g, x).map((s) => s.id),
        medical: x.medical,
        emergencyName: x.emergencyName,
        emergencyPhone: x.emergencyPhone,
        photoConsent: x.photoConsent,
        fullYear: x.fullYear && !x.waitlist,
      }
    })
    if (preview) {
      setError({ error: 'Preview only — nothing is booked from here.' })
      return
    }
    start(async () => {
      const r = await bookFlow({ program: term.id, children, contact, terms: agree, referralCode: referral, waitlist: d.waitlist })
      if (!r) return
      if ('waitlisted' in r) return setDone(r)
      setError(r)
      if (r.code === 'login') {
        try { sessionStorage.setItem(STORE, JSON.stringify({ term: term.id, basket, draft: d, step: 'review' })) } catch {}
      }
      if (r.code === 'year' && r.child !== undefined) {
        // Send that child back to pick for the right year
        const x = list[r.child]
        const year = Number(x.dob.slice(0, 4))
        if (r.child < basket.length) setBasket((b) => b.filter((_, i) => i !== r.child))
        setD({ ...x, birthYear: year, perWeek: null, days: [], slotIds: {} })
        setStep('perWeek')
      }
      if (r.code === 'full' && r.child === list.length - 1 && !d.waitlist) setStep('days')
    })
  }

  if (done) {
    return (
      <div role="status" className="rounded-sm border border-line bg-surface-2 p-7">
        <h2 className="font-display text-3xl font-bold uppercase">You’re on the waitlist</h2>
        <p className="mt-3 text-muted">Nothing has been charged. We’ll email <strong>{done.waitlisted[0]?.email}</strong> as soon as a place comes up for {done.waitlisted.map((w) => w.name).join(' and ')}, with a link to confirm and pay.</p>
        <p className="mt-2 text-sm text-muted">Reference {done.waitlisted.map((w) => w.reference).join(', ')}</p>
      </div>
    )
  }

  return (
    <div className="pb-28" data-flow-step={step}>
      <div className="mb-6 flex items-center justify-between gap-3">
        {step !== 'who' || basket.length ? (
          <button type="button" onClick={back} className="min-h-11 text-sm font-semibold underline underline-offset-4" data-back>← Back</button>
        ) : <span />}
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted" aria-live="polite">Step {n + 1} of {steps.length}</p>
      </div>
      <div className="mb-8 h-1 w-full bg-line" aria-hidden><div className="h-1 bg-accent transition-all" style={{ width: `${((n + 1) / steps.length) * 100}%` }} /></div>

      {error && 'error' in error && (
        <div role="alert" className="mb-6 rounded-sm border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error.error}
          {error.code === 'login' && <> <Link href={`/login?next=${encodeURIComponent('/academy/book')}`} className="font-semibold underline">Log in</Link></>}
        </div>
      )}

      {step === 'who' && (
        <section aria-labelledby="h-who">
          <h2 id="h-who" tabIndex={-1} className="outline-none focus-visible:outline-none font-display text-3xl font-bold uppercase">{basket.length ? 'Add another child' : 'Who is it for?'}</h2>
          {data.signedIn && kids.length > 0 ? (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {kids.map((k) => {
                const g = k.birthYear ? options.groups.find((x) => x.birthYears.includes(k.birthYear!)) : null
                const inBasket = basket.some((b) => b.kidId === k.id)
                return (
                  <button key={k.id} type="button" className={card} disabled={!!k.booked || inBasket} onClick={() => pickKid(k.id)} data-kid={k.firstName}>
                    <span className="block font-display text-2xl font-semibold uppercase">{k.firstName}</span>
                    <span className="mt-1 block text-sm text-muted">{k.booked ?? (inBasket ? 'Added' : g ? `${g.label} · born ${k.birthYear}` : k.birthYear ? `Born ${k.birthYear} — no academy group this term` : 'Add a date of birth to book')}</span>
                  </button>
                )
              })}
              <NewChild onDone={(c) => { setD({ ...blank(), ...c }); setStep('perWeek') }} />
            </div>
          ) : (
            <>
              <p className="mt-2 text-muted">What year was your child born?</p>
              <div className="mt-6 space-y-6">
                {options.groups.map((g) => (
                  <div key={g.key} role="group" aria-label={g.label}>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{g.label}</p>
                    <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {[...g.birthYears].sort((a, b) => b - a).map((y) => (
                        <button key={y} type="button" className={`${card} p-4 text-center`} aria-pressed={d.birthYear === y} onClick={() => pickYear(y)} data-year={y}>
                          <span className="font-display text-2xl font-semibold">{y}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-6 text-sm text-muted">Year not listed? We don’t have an academy group for this age this term — <a href={contactHref} className="underline">get in touch</a> and we’ll let you know what’s coming up.</p>
            </>
          )}
        </section>
      )}

      {step === 'perWeek' && (
        group ? (
          <section aria-labelledby="h-week">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{d.firstName ? `${d.firstName} · ` : ''}{group.label}</p>
            <h2 id="h-week" tabIndex={-1} className="outline-none focus-visible:outline-none mt-1 font-display text-3xl font-bold uppercase">How many sessions a week?</h2>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {([1, 2] as const).filter((k) => k === 1 || group.twoAWeek).map((k) => {
                const r = range(group, k)
                return (
                  <button key={k} type="button" className={`${card} relative`} aria-pressed={d.perWeek === k && !d.fullYear} onClick={() => pickPerWeek(k)} disabled={!r} data-per-week={k}>
                    {k === 2 && <span className="absolute right-3 top-3 bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-ink">Best value</span>}
                    <span className="block font-display text-2xl font-semibold uppercase">{k} session{k === 2 ? 's' : ''} a week</span>
                    {r && (
                      <span className="mt-2 block text-sm">
                        {aud(r.per)} a session · {r.lo === r.hi ? `${r.lo} sessions` : `${r.lo}–${r.hi} sessions`} · <strong>{r.lo === r.hi ? aud(r.per * r.lo) : `${aud(r.per * r.lo)}–${aud(r.per * r.hi)}`} for the term</strong>
                      </span>
                    )}
                    <span className="mt-1 block text-xs text-muted">{group.length}{k === 2 && group.saving ? ` · Save ${aud(group.saving)} a session` : ''}</span>
                  </button>
                )
              })}
            </div>
            {data.fullYear && (() => {
              const yr = yearRange(group, data.fullYear)
              if (!yr) return null
              return (
                <button type="button" className={`${card} relative mt-3`} aria-pressed={d.fullYear} onClick={() => pickPerWeek('year')} data-per-week="year">
                  <span className="absolute right-3 top-3 bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-ink">Save {data.fullYear.pct}%</span>
                  <span className="block font-display text-2xl font-semibold uppercase">Full year</span>
                  <span className="mt-2 block text-sm">2 sessions a week in Terms 1 &amp; 4, 1 a week in Terms 2 &amp; 3 · <strong>{yr.lo === yr.hi ? aud(yr.lo) : `${aud(yr.lo)}–${aud(yr.hi)}`} for the year</strong></span>
                  <span className="mt-1 block text-xs text-muted">Pay once. Choose your Term 1 days now, and each later term’s day 4 weeks before it starts.</span>
                </button>
              )
            })()}
            {!group.twoAWeek && <p className="mt-4 text-sm text-muted">This term it’s 1 session a week for {group.label}.</p>}
          </section>
        ) : (
          <NoGroup year={d.birthYear} contactHref={contactHref} />
        )
      )}

      {step === 'days' && group && (
        <section aria-labelledby="h-days">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{d.firstName ? `${d.firstName} · ` : ''}{group.label} · {d.fullYear ? 'Full year · Term 1: 2 a week' : `${d.perWeek} a week`}</p>
          <h2 id="h-days" tabIndex={-1} className="outline-none focus-visible:outline-none mt-1 font-display text-3xl font-bold uppercase">Which {d.perWeek === 2 ? 'days' : 'day'}?</h2>
          {d.perWeek === 1 ? (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {group.days.map((day) => <DayCard key={day.weekday} day={day} group={group} selected={d.days[0] === day.weekday} onPick={() => continueDays([day.weekday])} onWaitlist={() => joinWaitlist([day.weekday])} />)}
            </div>
          ) : group.pairs.length === 1 ? (
            <div className="mt-6 space-y-4">
              <PairCard group={group} pair={group.pairs[0]} selected onPick={() => continueDays([...group.pairs[0]])} onWaitlist={() => joinWaitlist([...group.pairs[0]])} />
              <p className="text-sm text-muted">This is the only option for {group.label}.</p>
              {!group.pairs[0].some((x) => group.days.find((y) => y.weekday === x)?.full) && <button type="button" className={primary} onClick={() => continueDays([...group.pairs[0]])}>Continue</button>}
            </div>
          ) : (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {group.pairs.map((pair) => <PairCard key={pair.join()} group={group} pair={pair} selected={d.days.join() === pair.join()} onPick={() => continueDays([...pair])} onWaitlist={() => joinWaitlist([...pair])} />)}
            </div>
          )}
        </section>
      )}

      {step === 'time' && group && (
        <section aria-labelledby="h-time">
          <h2 id="h-time" tabIndex={-1} className="outline-none focus-visible:outline-none font-display text-3xl font-bold uppercase">Which time?</h2>
          <div className="mt-6 space-y-6">
            {d.days.map((day) => {
              const opts = group.days.find((x) => x.weekday === day)?.slots.filter((s) => !s.full) ?? []
              if (opts.length < 2) return null
              return (
                <div key={day} role="group" aria-label={day}>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{day}</p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {opts.map((s) => (
                      <button key={s.id} type="button" className={card} aria-pressed={d.slotIds[day] === s.id} onClick={() => update({ slotIds: { ...d.slotIds, [day]: s.id } })} data-time={s.time}>
                        <span className="block font-display text-2xl font-semibold">{s.time}</span>
                        {s.remaining !== null && <span className="text-xs text-muted">{s.remaining} place{s.remaining === 1 ? '' : 's'} left</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
            <button type="button" className={primary} disabled={chosenSlots(group, d).length !== d.days.length} onClick={() => setStep('review')}>Continue</button>
          </div>
        </section>
      )}

      {step === 'review' && group && (
        <section aria-labelledby="h-review" className="space-y-6">
          <h2 id="h-review" tabIndex={-1} className="outline-none focus-visible:outline-none font-display text-3xl font-bold uppercase">{d.waitlist ? 'Join the waitlist' : 'Review and pay'}</h2>
          {[...(d.waitlist ? [] : basket), d].map((x, i, all) => {
            const g = options.groups.find((gg) => gg.birthYears.includes(x.birthYear ?? 0))!
            const q = quote(g, x, data.fullYear)
            const isCurrent = i === all.length - 1
            const slots = x.waitlist ? x.days.map((day) => g.days.find((y) => y.weekday === day)!.slots[0]) : q.slots
            const dates = slots.flatMap((s) => s.dates).sort()
            const skipped = slots.flatMap((s) => s.skipped.map((k) => ({ ...k, weekday: s.weekday })))
            return (
              <div key={i} className="rounded-sm border border-line bg-surface-2 p-5" data-review-child={x.firstName || x.birthYear}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-display text-xl font-semibold uppercase">{x.firstName || `Born ${x.birthYear}`} · {g.label}</p>
                  {!isCurrent && <button type="button" className="text-sm underline" onClick={() => setBasket((b) => b.filter((_, j) => j !== i))}>Remove</button>}
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
                  <dt className="text-muted">Training</dt><dd>{slots.map((s) => `${s.weekday} ${s.time}`).join(' & ')}</dd>
                  {dates.length > 0 && <><dt className="text-muted">Dates</dt><dd>{longDay(dates[0])} – {longDay(dates[dates.length - 1])}</dd></>}
                  {!x.waitlist && <><dt className="text-muted">Sessions</dt><dd data-sessions={q.count}>{q.count} sessions × {aud(q.per)}</dd></>}
                  {skipped.length > 0 && <><dt className="text-muted">No session</dt><dd>{skipped.map((k) => `${short(k.date)}${k.note ? ` (${k.note.replace(/^No session — /, '')})` : ''}`).join(', ')}</dd></>}
                  <dt className="text-muted">Location</dt><dd>{slots[0]?.venue || term.location}</dd>
                  {!x.waitlist && !q.year && <><dt className="text-muted">Term total</dt><dd className="font-semibold" data-child-total={q.total}>{aud(q.total)}</dd></>}
                </dl>
                {q.year && (
                  <div className="mt-4 border-t border-line pt-4" data-year-breakdown>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Full year</p>
                    <table className="mt-2 w-full text-sm">
                      <tbody>
                        <tr><td className="py-1">{term.title} · {slots.map((s) => DAY_SHORT[s.weekday]).join(' & ')} · {q.count} sessions</td><td className="py-1 text-right">{aud(q.year.term)}</td></tr>
                        {q.year.later.map((c) => (
                          <tr key={c.termId}><td className="py-1">{c.title} · {c.perWeek} a week · up to {c.sessions} sessions{c.pickFrom ? ` · choose from ${short(c.pickFrom.slice(0, 10))}` : ''}</td><td className="py-1 text-right">{aud(c.amount)}</td></tr>
                        ))}
                        <tr className="text-muted"><td className="py-1">Full-year discount ({q.year.pct}%)</td><td className="py-1 text-right">−{aud(q.year.saving)}</td></tr>
                        <tr className="font-semibold"><td className="py-1">Total for the year</td><td className="py-1 text-right" data-child-total={q.total}>{aud(q.total)}</td></tr>
                      </tbody>
                    </table>
                    <p className="mt-2 text-xs text-muted">Terms 2–4 are charged at the most sessions on offer. If the day you choose has fewer, the difference comes back as account credit.</p>
                  </div>
                )}
                {isCurrent && <ChildDetails d={x} signedIn={!!kid} onChange={update} />}
              </div>
            )
          })}

          {!d.waitlist && <button type="button" className="w-full rounded-sm border border-dashed border-line px-4 py-4 text-sm font-semibold" onClick={addAnother} data-add-child>+ Add another child</button>}

          {!data.signedIn && (
            <fieldset className="rounded-sm border border-line p-5">
              <legend className="px-2 font-display text-lg font-semibold uppercase">Your details</legend>
              <p className="text-sm text-muted">We’ll make your family account so you can see sessions and manage bookings. Already have one? <Link className="underline" href={`/login?next=${encodeURIComponent('/academy/book')}`}>Log in</Link>.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm">First name<input className={input} autoComplete="given-name" value={contact.firstName} onChange={(e) => setContact({ ...contact, firstName: e.target.value })} /></label>
                <label className="text-sm">Last name<input className={input} autoComplete="family-name" value={contact.lastName} onChange={(e) => setContact({ ...contact, lastName: e.target.value })} /></label>
                <label className="text-sm">Email<input className={input} type="email" autoComplete="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} /></label>
                <label className="text-sm">Mobile<input className={input} type="tel" autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></label>
              </div>
            </fieldset>
          )}
          {data.signedIn && !contact.phone && (
            <label className="block text-sm">Your mobile<input className={input} type="tel" autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></label>
          )}
          {!d.waitlist && <label className="block text-sm">Referral code (optional)<input className={input} value={referral} onChange={(e) => setReferral(e.target.value)} /></label>}
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />
            <span>I agree to the <PolicyLink k="codeOfConduct">Code of Conduct</PolicyLink>, <PolicyLink k="childSafe">Child Safe policy</PolicyLink> and <PolicyLink k="refunds">refund policy</PolicyLink>, and confirm the details are correct.</span>
          </label>
          <button type="button" className={primary} disabled={pending || !agree} onClick={submit} data-pay>
            {pending ? 'Please wait…' : d.waitlist ? 'Join waitlist · no charge' : `Pay ${aud(grand)}`}
          </button>
        </section>
      )}

      {step !== 'who' && group && <SummaryBar group={group} d={d} total={step === 'review' && !d.waitlist ? grand : d.days.length && !d.waitlist ? quote(group, d, data.fullYear).total : null} count={everyone.length} />}
    </div>
  )
}

function NoGroup({ year, contactHref }: { year: number | null; contactHref: string }) {
  return (
    <div className="rounded-sm border border-line bg-surface-2 p-6" data-no-group>
      <h2 className="font-display text-2xl font-bold uppercase">No academy group this term</h2>
      <p className="mt-2 text-muted">We don’t have an academy group for {year ? `players born in ${year}` : 'this age'} this term. <a href={contactHref} className="underline">Contact us</a> and we’ll let you know what’s coming up.</p>
    </div>
  )
}

function dayLine(s: SlotOption) {
  const skipped = s.skipped.map((k) => short(k.date)).join(', ')
  return `${s.left} session${s.left === 1 ? '' : 's'}${skipped ? ` — no session ${skipped}` : ''}`
}

function DayCard({ day, group, selected, onPick, onWaitlist }: { day: DayOption; group: GroupOption; selected: boolean; onPick: () => void; onWaitlist: () => void }) {
  const open = day.slots.filter((s) => !s.full && s.bookable)
  const s = open[0] ?? day.slots[0]
  if (day.full)
    return (
      <div className={`${card} opacity-80`} data-day={day.weekday} data-full>
        <span className="block font-display text-2xl font-semibold uppercase">{day.weekday}</span>
        <span className="block text-sm text-muted">{day.slots.map((x) => x.time).join(' or ')}</span>
        <button type="button" onClick={onWaitlist} className="mt-3 border border-line px-3 py-2 text-xs font-semibold uppercase tracking-wider">Full — join waitlist</button>
      </div>
    )
  return (
    <button type="button" className={card} aria-pressed={selected} onClick={onPick} disabled={!open.length} data-day={day.weekday}>
      <span className="block font-display text-2xl font-semibold uppercase">{day.weekday}</span>
      <span className="block text-sm">{open.map((x) => x.time).join(' or ')}</span>
      <span className="mt-1 block text-xs text-muted">{dayLine(s)}{group.price1 != null ? ` · ${aud(group.price1 * s.left)}` : ''}</span>
      {s.remaining !== null && s.remaining <= 5 && <span className="mt-1 block text-xs text-amber-300">{s.remaining} place{s.remaining === 1 ? '' : 's'} left</span>}
    </button>
  )
}

function PairCard({ group, pair, selected, onPick, onWaitlist }: { group: GroupOption; pair: [string, string]; selected: boolean; onPick: () => void; onWaitlist: () => void }) {
  const days = pair.map((p) => group.days.find((d) => d.weekday === p)!)
  const full = days.some((d) => d.full)
  const first = days.map((d) => d.slots.find((s) => !s.full) ?? d.slots[0])
  const count = first.reduce((n, s) => n + s.left, 0)
  const title = `${pair[0]} & ${pair[1]}`
  if (full)
    return (
      <div className={`${card} opacity-80`} data-pair={pair.map((p) => DAY_SHORT[p]).join('-')} data-full>
        <span className="block font-display text-2xl font-semibold uppercase">{title}</span>
        <span className="block text-sm text-muted">{days.filter((d) => d.full).map((d) => d.weekday).join(' & ')} full</span>
        <button type="button" onClick={onWaitlist} className="mt-3 border border-line px-3 py-2 text-xs font-semibold uppercase tracking-wider">Full — join waitlist</button>
      </div>
    )
  return (
    <button type="button" className={card} aria-pressed={selected} onClick={onPick} data-pair={pair.map((p) => DAY_SHORT[p]).join('-')}>
      <span className="block font-display text-2xl font-semibold uppercase">{title}</span>
      <span className="block text-sm">{days.map((d) => `${DAY_SHORT[d.weekday]} ${d.slots.filter((s) => !s.full).map((s) => s.time).join(' or ')}`).join(' · ')}</span>
      <span className="mt-1 block text-xs text-muted">{first.map((s) => `${DAY_SHORT[s.weekday]}: ${dayLine(s)}`).join(' · ')} · {count} sessions{group.price2 != null ? ` · ${aud(group.price2 * count)}` : ''}</span>
    </button>
  )
}

function ChildDetails({ d, signedIn, onChange }: { d: Draft; signedIn: boolean; onChange: (p: Partial<Draft>) => void }) {
  return (
    <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
      {!signedIn && (
        <>
          <label className="text-sm">Child’s first name<input className={input} value={d.firstName} onChange={(e) => onChange({ firstName: e.target.value })} /></label>
          <label className="text-sm">Child’s last name<input className={input} value={d.lastName} onChange={(e) => onChange({ lastName: e.target.value })} /></label>
          <label className="text-sm sm:col-span-2">Date of birth (born {d.birthYear})
            <input className={input} type="date" value={d.dob} min={`${d.birthYear}-01-01`} max={`${d.birthYear}-12-31`} onChange={(e) => onChange({ dob: e.target.value })} data-dob />
          </label>
        </>
      )}
      {!d.waitlist && (
        <>
          <label className="text-sm sm:col-span-2">Medical conditions, allergies or injuries (optional)<textarea className={input} rows={2} value={d.medical} onChange={(e) => onChange({ medical: e.target.value })} /></label>
          <label className="text-sm">Emergency contact name<input className={input} value={d.emergencyName} onChange={(e) => onChange({ emergencyName: e.target.value })} /></label>
          <label className="text-sm">Emergency contact phone<input className={input} type="tel" value={d.emergencyPhone} onChange={(e) => onChange({ emergencyPhone: e.target.value })} /></label>
          <label className="flex items-start gap-3 text-sm sm:col-span-2"><input type="checkbox" checked={d.photoConsent} onChange={(e) => onChange({ photoConsent: e.target.checked })} className="mt-1" /> I consent to photos/video of this player being used in Academy communications.</label>
        </>
      )}
    </div>
  )
}

function NewChild({ onDone }: { onDone: (c: Partial<Draft>) => void }) {
  const [open, setOpen] = useState(false)
  const [c, setC] = useState({ firstName: '', lastName: '', dob: '' })
  if (!open)
    return (
      <button type="button" className={`${card} border-dashed`} onClick={() => setOpen(true)} data-new-child>
        <span className="block font-display text-2xl font-semibold uppercase">+ Add another child</span>
      </button>
    )
  const ok = c.firstName && c.lastName && /^\d{4}-\d{2}-\d{2}$/.test(c.dob)
  return (
    <div className="rounded-sm border border-line bg-surface-2 p-5 sm:col-span-2">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">First name<input className={input} value={c.firstName} onChange={(e) => setC({ ...c, firstName: e.target.value })} /></label>
        <label className="text-sm">Last name<input className={input} value={c.lastName} onChange={(e) => setC({ ...c, lastName: e.target.value })} /></label>
        <label className="text-sm">Date of birth<input className={input} type="date" value={c.dob} onChange={(e) => setC({ ...c, dob: e.target.value })} /></label>
      </div>
      <button type="button" className={`${primary} mt-4`} disabled={!ok} onClick={() => onDone({ ...c, birthYear: Number(c.dob.slice(0, 4)) })}>Continue</button>
    </div>
  )
}

function SummaryBar({ group, d, total, count }: { group: GroupOption; d: Draft; total: number | null; count: number }) {
  const parts = useMemo(() => [group.label, d.fullYear ? 'Full year' : d.perWeek ? `${d.perWeek} a week` : null, d.days.length ? d.days.map((x) => DAY_SHORT[x]).join(' & ') : null].filter(Boolean), [group, d])
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur" data-summary-bar>
      <div className="container-x flex items-center justify-between gap-3 py-3 text-sm">
        <span className="min-w-0 truncate">{parts.join(' · ')}{count > 1 ? ` · ${count} children` : ''}</span>
        {total != null && <strong className="shrink-0" data-total={total}>{aud(total)}</strong>}
      </div>
    </div>
  )
}
