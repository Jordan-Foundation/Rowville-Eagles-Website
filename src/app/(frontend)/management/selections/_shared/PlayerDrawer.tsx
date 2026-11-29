'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import type { PlayerCard } from '@/selections/player-card'
import { addNoteAction, playerCardAction, setOutcomeAction } from '../player-actions'

export type DrawerState = { id: number; order: number[] } | null

/**
 * A player's details without leaving the board: a side drawer on a computer, a bottom sheet on a phone.
 * Esc closes; ↑/↓ (or ←/→) and Previous / Next move through the same column. `actions` adds the board's own controls
 * (move to a team / age group). `onOutcome` lets the board update itself after an outcome change.
 */
export function PlayerDrawer({ state, onClose, onNavigate, actions, onOutcome }: {
  state: DrawerState
  onClose: () => void
  onNavigate: (id: number) => void
  actions?: (card: PlayerCard) => React.ReactNode
  onOutcome?: (id: number, outcome: 'successful' | 'unsuccessful' | 'another' | 'clear') => void
}) {
  const [card, setCard] = useState<PlayerCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const panel = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const opener = useRef<Element | null>(null)
  const id = state?.id ?? null

  const load = useCallback((pid: number) => {
    start(async () => {
      const r = await playerCardAction(pid)
      if (r.error) setError(r.error)
      else {
        setError(null)
        setCard(r.card ?? null)
      }
    })
  }, [])

  // Remember what opened the drawer so focus goes back there when it closes
  useEffect(() => {
    if (id === null) return
    if (!opener.current) opener.current = document.activeElement
    setStatus(null)
    setCard((c) => (c?.id === id ? c : null))
    load(id)
    closeBtn.current?.focus()
  }, [id, load])

  const close = useCallback(() => {
    onClose()
    const first = opener.current as HTMLElement | null
    opener.current = null
    setCard(null)
    // Back to the card of the player last shown (the board may have re-drawn it), else to whatever opened the drawer
    setTimeout(() => {
      const card = id !== null ? document.querySelector<HTMLElement>(`[data-entry="${id}"], [data-open-player="${id}"]`) : null
      ;(card ?? (first?.isConnected ? first : null))?.focus?.({ preventScroll: true })
    }, 0)
  }, [onClose, id])

  const idx = state ? state.order.indexOf(state.id) : -1
  const prev = state && idx > 0 ? state.order[idx - 1] : null
  const next = state && idx >= 0 && idx < state.order.length - 1 ? state.order[idx + 1] : null

  useEffect(() => {
    if (id === null) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select')
      if (typing) return
      if ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && next !== null) {
        e.preventDefault()
        onNavigate(next)
      }
      if ((e.key === 'ArrowUp' || e.key === 'ArrowLeft') && prev !== null) {
        e.preventDefault()
        onNavigate(prev)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [id, next, prev, close, onNavigate])

  if (!state) return null
  const c = card?.id === state.id ? card : null
  const setOutcome = (o: 'successful' | 'unsuccessful' | 'another' | 'clear') =>
    start(async () => {
      const r = await setOutcomeAction(state.id, o)
      if (r.error) setStatus(r.error)
      else {
        setStatus({ successful: 'Marked successful.', unsuccessful: 'Marked unsuccessful.', another: 'Marked needs another trial.', clear: 'Outcome cleared.' }[o])
        onOutcome?.(state.id, o)
        load(state.id)
      }
    })
  return (
    <div className="fixed inset-0 z-50" data-player-drawer>
      <div className="absolute inset-0 bg-black/60" onClick={close} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={c?.name ?? 'Player details'}
        className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl border border-line bg-surface text-sm shadow-2xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[28rem] md:rounded-none"
      >
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface px-5 py-3">
          <span className="mx-auto h-1 w-10 rounded-full bg-line md:hidden" aria-hidden="true" />
          <button type="button" onClick={() => prev !== null && onNavigate(prev)} disabled={prev === null} className="min-h-9 border border-line px-2 text-xs disabled:opacity-30" aria-label="Previous player">← Prev</button>
          <button type="button" onClick={() => next !== null && onNavigate(next)} disabled={next === null} className="min-h-9 border border-line px-2 text-xs disabled:opacity-30" aria-label="Next player">Next →</button>
          <span className="flex-1" />
          <button ref={closeBtn} type="button" onClick={close} className="min-h-9 border border-line px-3 text-xs font-semibold" aria-label="Close">Close ✕</button>
        </div>
        {error && <p role="alert" className="p-5 text-red-300">{error}</p>}
        {!c && !error && <p className="p-5 text-muted" aria-busy="true">Loading…</p>}
        {c && (
          <div data-card-for={c.name}>
            <div className="px-5 py-4">
              <h2 className="font-display text-2xl font-semibold uppercase">{c.name}</h2>
              <p className="text-muted">{[c.playing, c.position, c.team ? `In ${c.team}` : null].filter(Boolean).join(' · ')}</p>
              {c.status.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{c.status.map((s) => <span key={s} className="border border-line px-1.5 text-[11px]">{s}</span>)}</p>}
              {status && <p role="status" className="mt-2 text-emerald-300">{status}</p>}
            </div>
            <Section title="Player">
              <dl>
                <Row k="Date of birth" v={c.dob ? `${c.dob}${c.age !== null ? ` (age ${c.age})` : ''}` : null} />
                <Row k="Year of birth" v={c.birthYear} />
                <Row k="Gender" v={c.gender} />
                <Row k="Preferred position" v={c.position} />
                <Row k="Current / previous club" v={c.club} />
                <Row k="Shirt number" v={c.shirt} />
              </dl>
              {c.familyNotes && <p className="mt-2 text-muted">From the family: {c.familyNotes}</p>}
            </Section>
            <Section title="This trial">
              <ul className="space-y-0.5" data-trials>{c.trials.map((t) => <li key={t.label}>{t.status === 'Attended' ? '✓' : '·'} {t.label} — {t.status}</li>)}{!c.trials.length && <li className="text-muted">No trials booked.</li>}</ul>
              <p className="mt-2" data-outcome>Outcome: <strong>{c.outcome}</strong></p>
              {c.outcomeOpen && (
                <div className="mt-2 flex flex-wrap gap-2" aria-label="Set the outcome">
                  <button type="button" disabled={pending} onClick={() => setOutcome('successful')} className="min-h-9 border border-emerald-400/60 px-2.5 text-xs font-semibold text-emerald-200">Successful</button>
                  <button type="button" disabled={pending} onClick={() => setOutcome('unsuccessful')} className="min-h-9 border border-red-400/50 px-2.5 text-xs font-semibold text-red-200">Unsuccessful</button>
                  <button type="button" disabled={pending} onClick={() => setOutcome('another')} className="min-h-9 border border-amber-400/60 px-2.5 text-xs font-semibold text-amber-200">Another trial</button>
                  {(c.successful || c.unsuccessful) && <button type="button" disabled={pending} onClick={() => setOutcome('clear')} className="min-h-9 border border-line px-2.5 text-xs">Clear</button>}
                </div>
              )}
              {actions && <div className="mt-3">{actions(c)}</div>}
            </Section>
            <Section title="Coach notes & ratings">
              <ul className="space-y-2" data-notes>
                {c.notes.map((n) => (
                  <li key={n.id} className="border-l-2 border-line pl-2">
                    {n.rating && <span className="mr-1 border border-white px-1 text-xs font-bold" title="Rating">{n.rating}</span>}
                    {n.note}
                    <span className="block text-xs text-muted">{n.author} · {n.at}</span>
                  </li>
                ))}
                {!c.notes.length && <li className="text-muted">No notes yet.</li>}
              </ul>
              <NoteForm id={c.id} onSaved={() => { setStatus('Note saved.'); load(c.id) }} />
            </Section>
            <Section title="Training nights & game day">
              {c.prefs ? <dl><Row k="Training nights" v={c.prefs.nights} /><Row k="Game day" v={c.prefs.day} /></dl> : <p className="text-muted">Not answered yet.</p>}
            </Section>
            {(c.previous.length > 0 || c.siblings.length > 0) && (
              <Section title="History & family">
                {c.previous.map((x) => <p key={x.round}>{x.round}: {x.outcome}</p>)}
                {c.siblings.length > 0 && <p className="mt-1">Siblings: {c.siblings.map((s, i) => <span key={s.id}>{i ? ', ' : ''}<a href={`/management/players/${s.id}`} target="_blank" rel="noopener" className="underline">{s.name}</a>{s.born ? ` (${s.born})` : ''}</span>)}</p>}
              </Section>
            )}
            <Section title="Parents / guardians">
              {c.contactsHidden ? (
                <p className="text-muted">Contact details are hidden for coaches.</p>
              ) : (
                <ul className="space-y-1" data-parents>
                  {c.parents.map((x) => (
                    <li key={x.name}>
                      <strong>{x.name}</strong>
                      <span className="block">{x.phone && <a href={`tel:${x.phone.replace(/\s/g, '')}`} className="underline">{x.phone}</a>}{x.phone && x.email ? ' · ' : ''}{x.email && <a href={`mailto:${x.email}`} className="underline">{x.email}</a>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="Medical / allergies"><p>{c.medical || <span className="text-muted">None recorded.</span>}</p></Section>
            {c.pdr && (
              <Section title="Player Development Report">
                <p>Foundation+ {c.pdr.tier} · {c.pdr.passed} stage{c.pdr.passed === 1 ? '' : 's'} passed</p>
                {c.pdr.areas.length > 0 && <p className="text-muted">{c.pdr.areas.map((a) => `${a.name} ${a.passed}`).join(' · ')}</p>}
              </Section>
            )}
            {c.profileHref && <p className="border-t border-line px-5 py-4"><a href={c.profileHref} target="_blank" rel="noopener" className="font-semibold underline">Open full player profile ↗</a></p>}
          </div>
        )}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-4">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">{title}</h3>
      {children}
    </section>
  )
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  if (v === null || v === undefined || v === '') return null
  return <div className="flex justify-between gap-3 py-0.5"><dt className="text-muted">{k}</dt><dd className="text-right">{v}</dd></div>
}

function NoteForm({ id, onSaved }: { id: number; onSaved: () => void }) {
  const [note, setNote] = useState('')
  const [rating, setRating] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <form
      className="mt-3 space-y-2"
      aria-label="Add a note"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const r = await addNoteAction(id, note, rating || null)
          if (r.error) setErr(r.error)
          else {
            setErr(null)
            setNote('')
            setRating('')
            onSaved()
          }
        })
      }}
    >
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Add a note…" aria-label="Note" className="w-full border border-line bg-surface px-2 py-1.5" />
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1 text-xs">Rating
          <select value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Rating" className="border border-line bg-surface px-1 py-1">
            <option value="">—</option><option value="1">1</option><option value="2">2</option><option value="3">3</option>
          </select>
        </label>
        <button disabled={pending} className="min-h-9 border border-white px-3 text-xs font-semibold uppercase">Save note</button>
        {err && <span role="alert" className="text-xs text-red-300">{err}</span>}
      </div>
    </form>
  )
}
