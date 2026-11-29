'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { applyScholarshipAction, type AssistState } from './actions'

export type PlanRow = { n: number; when: string; amount: string; raw: number }
export type Assist = {
  plans: { monthly: PlanRow[] | null; fortnightly: PlanRow[] | null }
  total: string
  reviewTimeframe: string
  prefill: { parentName: string; email: string; mobile: string; players: string }
}

const field = 'min-h-11 w-full rounded-xl border border-line bg-surface px-3'

/**
 * "We're here to help": a payment plan or a scholarship application. Private and low-pressure — nothing about it
 * is shown anywhere else. Full screen on a phone.
 */
export function AssistanceModal({ assist, refCode, token, onClose, onChoosePlan }: { assist: Assist; refCode: string; token?: string; onClose: () => void; onChoosePlan: (f: 'monthly' | 'fortnightly') => void }) {
  const [view, setView] = useState<'choose' | 'plan' | 'scholarship'>('choose')
  const [freq, setFreq] = useState<'monthly' | 'fortnightly'>(assist.plans.monthly ? 'monthly' : 'fortnightly')
  const [state, apply, pending] = useActionState<AssistState, FormData>(applyScholarshipAction, {})
  const router = useRouter()
  const closeBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeBtn.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    onClose()
    if (state.ok) router.refresh()
  }
  const rows = assist.plans[freq]
  const anyPlan = Boolean(assist.plans.monthly || assist.plans.fortnightly)

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 md:items-center md:p-6" data-assist-modal>
      <div role="dialog" aria-modal="true" aria-labelledby="assist-title" className="relative h-full w-full overflow-y-auto bg-surface p-6 md:h-auto md:max-h-[90vh] md:max-w-3xl md:rounded-2xl md:p-8">
        <button ref={closeBtn} type="button" onClick={close} className="absolute right-4 top-4 min-h-10 rounded-full border border-line px-3 text-sm" aria-label="Close">Close ✕</button>
        <h2 id="assist-title" className="pr-24 font-[family-name:var(--font-barlow)] text-3xl font-extrabold uppercase">We’re here to help</h2>
        <p className="mt-2 text-muted">Every child should have the chance to play. Choose an option below. All requests are confidential.</p>

        {state.ok ? (
          <div className="mt-6 rounded-2xl border border-emerald-500/50 bg-emerald-500/10 p-5" role="status" data-scholarship-done>
            <p className="text-lg font-semibold">Thank you — we’ve received your application.</p>
            <p className="mt-2">The club will be in touch {assist.reviewTimeframe}. {assist.prefill.players.split(' ')[0]}’s place is held while we review it, so there’s nothing you need to do in the meantime. We’ve sent you an email too.</p>
            <button type="button" onClick={close} className="mt-4 rounded-full bg-brand px-5 py-2.5 font-semibold text-white">Done</button>
          </div>
        ) : view === 'choose' ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {anyPlan && (
              <button type="button" onClick={() => setView('plan')} className="rounded-2xl border border-line p-5 text-left hover:border-brand" data-assist-option="plan">
                <span className="block text-lg font-semibold">Organise a payment plan</span>
                <span className="mt-1 block text-muted">Spread the cost into smaller automatic payments.</span>
              </button>
            )}
            <button type="button" onClick={() => setView('scholarship')} className="rounded-2xl border border-line p-5 text-left hover:border-brand" data-assist-option="scholarship">
              <span className="block text-lg font-semibold">Apply for a scholarship</span>
              <span className="mt-1 block text-muted">Tell us a little about your situation and we’ll be in touch.</span>
            </button>
          </div>
        ) : view === 'plan' ? (
          <div className="mt-6 space-y-4" data-plan-picker>
            <button type="button" onClick={() => setView('choose')} className="text-sm underline">← Back</button>
            <h3 className="text-xl font-semibold">Organise a payment plan</h3>
            <p className="text-muted">The {assist.total} is split into equal automatic payments on your card. No extra fees, and you can pay the rest off early at any time.</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How often">
              {(['monthly', 'fortnightly'] as const).filter((f) => assist.plans[f]).map((f) => (
                <label key={f} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 has-[:checked]:border-brand has-[:checked]:bg-brand/10">
                  <input type="radio" name="freq" value={f} checked={freq === f} onChange={() => setFreq(f)} /> {f === 'monthly' ? `Monthly · ${assist.plans.monthly!.length} payments` : `Fortnightly · ${assist.plans.fortnightly!.length} payments`}
                </label>
              ))}
            </div>
            {rows && (
              <table className="w-full text-sm" aria-label="Payment schedule" data-schedule={freq}>
                <tbody className="divide-y divide-line">
                  {rows.map((r) => <tr key={r.n}><td className="py-2">Payment {r.n}</td><td className="py-2">{r.when}</td><td className="py-2 text-right font-semibold">{r.amount}</td></tr>)}
                </tbody>
              </table>
            )}
            <button type="button" onClick={() => { onChoosePlan(freq); onClose() }} className="w-full rounded-full bg-accent px-6 py-3.5 font-semibold text-accent-ink">Use this plan</button>
            <p className="text-xs text-muted">You’ll pay the first payment today; we’ll save your card for the rest.</p>
          </div>
        ) : (
          <form action={apply} className="mt-6 space-y-4" aria-label="Scholarship application">
            <button type="button" onClick={() => setView('choose')} className="text-sm underline">← Back</button>
            <h3 className="text-xl font-semibold">Apply for a scholarship</h3>
            <input type="hidden" name="ref" value={refCode} />
            {token && <input type="hidden" name="t" value={token} />}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-sm font-semibold">Parent / guardian<input name="parentName" required defaultValue={assist.prefill.parentName} className={`${field} font-normal`} /></label>
              <label className="grid gap-1 text-sm font-semibold">Email<input name="email" type="email" required defaultValue={assist.prefill.email} className={`${field} font-normal`} /></label>
              <label className="grid gap-1 text-sm font-semibold">Mobile<input name="mobile" type="tel" defaultValue={assist.prefill.mobile} className={`${field} font-normal`} /></label>
            </div>
            <label className="grid gap-1 text-sm font-semibold">Player(s)<input name="players" defaultValue={assist.prefill.players} className={`${field} font-normal`} /></label>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-semibold">What level of support would help?</legend>
              {[['full', 'Full registration'], ['part', 'Part of the registration'], ['unsure', 'Not sure']].map(([v, l]) => <label key={v} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-4 text-sm has-[:checked]:border-brand"><input type="radio" name="supportLevel" value={v} required /> {l}</label>)}
            </fieldset>
            <label className="grid gap-1 text-sm font-semibold">Tell us a little about your situation (optional)
              <span className="text-xs font-normal text-muted">Share as much or as little as you’re comfortable with.</span>
              <textarea name="situation" rows={4} maxLength={3000} className={`${field} py-2 font-normal`} />
            </label>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-semibold">Would a payment plan for any remaining amount help?</legend>
              <div className="flex gap-2">{[['yes', 'Yes'], ['no', 'No']].map(([v, l]) => <label key={v} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm has-[:checked]:border-brand"><input type="radio" name="wantsPlan" value={v} /> {l}</label>)}</div>
            </fieldset>
            <label className="grid gap-1 text-sm font-semibold">Anything else we should know? (optional)<textarea name="other" rows={2} maxLength={2000} className={`${field} py-2 font-normal`} /></label>
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="understand" required className="mt-1" /> <span>I understand applications are reviewed by the club’s directors and kept confidential.</span></label>
            <p className="text-xs text-muted">No documents or proof of income needed.</p>
            {state.error && <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700">{state.error}</p>}
            <button disabled={pending} className="w-full rounded-full bg-brand px-6 py-3.5 font-semibold text-white disabled:opacity-60">{pending ? 'Sending…' : 'Send my application'}</button>
          </form>
        )}
      </div>
    </div>
  )
}
