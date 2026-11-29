'use client'

import { PayeeChip } from '@/components/PayeeChip'
import { ReferralCodeField } from '@/components/forms/ReferralCodeField'

import { PolicyLink } from '@/components/PolicyLink'
import { useActionState, useState } from 'react'
import { createPortal, useFormStatus } from 'react-dom'
import { Field, Fieldset, Input, inputCls } from '@/components/forms/Field'
import { DAY_OPTIONS, NIGHT_OPTIONS, SURVEY_WORDING } from '@/selections/flow'
import { payForSelection, type PayState } from './actions'
import { AssistanceModal, type Assist } from './AssistanceModal'

const radio = 'flex min-h-12 items-center gap-3 rounded-xl border border-line px-4 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand/10'

export function PayForm({ refCode, token, price, defaults, payeeLabel, askPrefs, assist }: { payeeLabel: string; refCode: string; token?: string; price: string; askPrefs?: boolean; assist?: Assist | null; defaults: { medical?: string; emergencyName?: string; emergencyPhone?: string; photoConsent?: boolean; trainingNights?: string | null; gameDay?: string | null } }) {
  const [state, action] = useActionState<PayState, FormData>(payForSelection, {})
  const v = state.values ?? {}
  const [plan, setPlan] = useState<'' | 'monthly' | 'fortnightly'>((v.plan as 'monthly' | 'fortnightly') ?? '')
  const [helpOpen, setHelpOpen] = useState(false)
  const rows = plan && assist ? assist.plans[plan] : null
  const nights = v.trainingNights ?? defaults.trainingNights ?? ''
  const day = v.gameDay ?? defaults.gameDay ?? ''
  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="ref" value={refCode} />
      {token && <input type="hidden" name="t" value={token} />}
      <input type="hidden" name="plan" value={rows ? plan : ''} />
      {askPrefs && (
        <section className="space-y-5 rounded-2xl border border-line p-5" aria-label="Training and game day preferences" data-accept-prefs>
          <div>
            <h2 className="text-lg font-semibold">Training nights &amp; game day</h2>
            <p className="mt-1 text-sm text-muted">{SURVEY_WORDING}</p>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 font-semibold">Preferred training nights</legend>
            {NIGHT_OPTIONS.map((o) => <label key={o.value} className={radio}><input type="radio" name="trainingNights" value={o.value} required defaultChecked={nights === o.value} /> {o.label}</label>)}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 font-semibold">Preferred game day</legend>
            {DAY_OPTIONS.map((o) => <label key={o.value} className={radio}><input type="radio" name="gameDay" value={o.value} required defaultChecked={day === o.value} /> {o.label}</label>)}
          </fieldset>
        </section>
      )}
      <Fieldset legend="Player details">
        <div className="sm:col-span-2">
          <Field label="Medical conditions, allergies or injuries" hint="Shared only with coaches and team managers.">
            <textarea name="medical" rows={2} className={inputCls} defaultValue={v.medical ?? defaults.medical ?? ''} />
          </Field>
        </div>
        <Input label="Emergency contact name" name="emergencyName" required defaultValue={v.emergencyName ?? defaults.emergencyName ?? ''} />
        <Input label="Emergency contact phone" name="emergencyPhone" type="tel" required defaultValue={v.emergencyPhone ?? defaults.emergencyPhone ?? ''} />
        <label className="flex items-start gap-3 text-sm sm:col-span-2">
          <input type="checkbox" name="photoConsent" defaultChecked={v.photoConsent ? v.photoConsent === 'on' : Boolean(defaults.photoConsent)} className="mt-1" />
          <span>Photos/video of this player may be used in club communications.</span>
        </label>
      </Fieldset>
      <ReferralCodeField defaultValue={v.referralCode} />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="terms" required className="mt-1" />
        <span>I agree to the club’s <PolicyLink k="codeOfConduct">Code of Conduct</PolicyLink>, <PolicyLink k="childSafe">Child Safe policy</PolicyLink> and <PolicyLink k="refunds">registration and refund terms</PolicyLink>.</span>
      </label>
      {state.error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700">{state.error}</p>}
      {rows && (
        <section className="rounded-2xl border border-brand/50 bg-brand/5 p-4 text-sm" aria-label="Your payment plan" data-plan-summary={plan}>
          <p className="font-semibold">Payment plan · {plan === 'monthly' ? 'monthly' : 'fortnightly'} · {rows.length} payments</p>
          <ul className="mt-2 space-y-0.5">{rows.map((r) => <li key={r.n} className="flex justify-between gap-3"><span>{r.when}</span><span>{r.amount}</span></li>)}</ul>
          <button type="button" onClick={() => setPlan('')} className="mt-2 text-xs underline">Pay in full instead</button>
        </section>
      )}
      {payeeLabel && <PayeeChip label={payeeLabel} />}
      <Submit price={rows ? rows[0].amount : price} plan={Boolean(rows)} />
      {assist && (
        <p className="text-center">
          <button type="button" onClick={() => setHelpOpen(true)} className="text-sm text-muted underline underline-offset-4 hover:text-ink" data-assist-link>Need financial assistance?</button>
        </p>
      )}
      {helpOpen && assist && createPortal(<AssistanceModal assist={assist} refCode={refCode} token={token} onClose={() => setHelpOpen(false)} onChoosePlan={(f) => setPlan(f)} />, document.body)}
    </form>
  )
}

function Submit({ price, plan }: { price: string; plan?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className="w-full rounded-full bg-accent px-6 py-4 font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
      {pending ? 'Starting payment…' : plan ? `Pay ${price} today & start my plan` : `Pay ${price} & complete registration`}
    </button>
  )
}
