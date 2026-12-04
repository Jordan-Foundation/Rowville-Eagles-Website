'use client'

import { useActionState } from 'react'
import { pickDays, type PickState } from './actions'

export type PickOption = { value: string; title: string; detail: string; credit: string | null }

export function PickForm({ reg, options }: { reg: number; options: PickOption[] }) {
  const [state, action, pending] = useActionState<PickState, FormData>(pickDays, {})
  return (
    <form action={action} className="mt-8 space-y-3">
      <input type="hidden" name="reg" value={reg} />
      <fieldset className="space-y-3">
        <legend className="sr-only">Choose</legend>
        {options.map((o, i) => (
          <label key={o.value} className="flex cursor-pointer items-start gap-4 rounded-sm border border-line bg-surface-2 p-5 has-[:checked]:border-ink has-[:checked]:ring-1 has-[:checked]:ring-ink" data-choice={o.title}>
            <input type="radio" name="choice" value={o.value} defaultChecked={options.length === 1 && i === 0} required className="mt-1.5" />
            <span>
              <span className="block font-display text-2xl font-semibold uppercase">{o.title}</span>
              <span className="block text-sm">{o.detail}</span>
              {o.credit && <span className="mt-1 block text-xs text-muted">{o.credit}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {state.error && <p role="alert" className="text-sm text-red-300">{state.error}</p>}
      <button disabled={pending} className="w-full bg-accent px-6 py-4 font-semibold uppercase tracking-[0.18em] text-accent-ink transition hover:brightness-110 disabled:opacity-50">{pending ? 'Please wait…' : 'Confirm'}</button>
    </form>
  )
}
