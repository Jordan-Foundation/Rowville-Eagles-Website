'use client'

import { useActionState } from 'react'
import { notifyMe, type NotifyState } from './actions'

export function NotifyForm({ program }: { program: number | null }) {
  const [state, action, pending] = useActionState<NotifyState, FormData>(notifyMe, {})
  if (state.done) return <p role="status" className="mt-5 font-semibold" data-notify-done>Thanks — we’ll email you when bookings open.</p>
  return (
    <form action={action} className="mt-5 flex flex-col gap-3 sm:flex-row" aria-label="Notify me">
      {program && <input type="hidden" name="program" value={program} />}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      <label className="sr-only" htmlFor="notify-email">Email</label>
      <input id="notify-email" name="email" type="email" required placeholder="you@example.com" className="min-h-12 flex-1 rounded-sm border border-line bg-surface px-3" />
      <button disabled={pending} className="min-h-12 bg-accent px-6 text-sm font-semibold uppercase tracking-[0.15em] text-accent-ink disabled:opacity-60">{pending ? 'Please wait…' : 'Notify me'}</button>
      {state.error && <p role="alert" className="text-sm text-red-300 sm:basis-full">{state.error}</p>}
    </form>
  )
}
