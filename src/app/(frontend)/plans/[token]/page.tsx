import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { payload } from '@/lib/payload'
import { formatAUD, formatDate } from '@/lib/format'
import { finishCardUpdate, payOffRemaining, PlanError, planByToken, planTotals, startCardUpdate } from '@/finance/assist/plans'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Your payment plan', robots: { index: false } }

const STATUS: Record<string, string> = { scheduled: 'Upcoming', paid: 'Paid', failed: 'Didn’t go through — we’ll try again', overdue: 'Overdue', cancelled: 'Cancelled' }

async function updateCard(fd: FormData) {
  'use server'
  const plan = await planByToken(await payload(), String(fd.get('token') ?? ''))
  if (!plan) return
  redirect(await startCardUpdate(await payload(), plan))
}

async function payOff(fd: FormData) {
  'use server'
  const token = String(fd.get('token') ?? '')
  const p = await payload()
  const plan = await planByToken(p, token)
  if (!plan) return
  let msg: string
  try {
    const amount = await payOffRemaining(p, plan)
    msg = `done=${encodeURIComponent(`Thank you — ${formatAUD(amount)} paid. Your plan is complete.`)}`
  } catch (e) {
    msg = `error=${encodeURIComponent(e instanceof PlanError ? e.message : 'Something went wrong — please try again.')}`
  }
  redirect(`/plans/${token}?${msg}`)
}

/** A family's payment plan (from the emailed link or My account): what's paid, what's next, update the card, pay it off. */
export default async function PlanPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ card?: string; session_id?: string; done?: string; error?: string }> }) {
  const { token } = await params
  const sp = await searchParams
  const p = await payload()
  let plan = await planByToken(p, token)
  if (!plan) notFound()
  // Back from updating the card: use it, and take anything that didn't go through
  let notice: string | null = sp.done ?? null
  let problem: string | null = sp.error ?? null
  if (sp.card === 'done' || sp.card === 'test') {
    try {
      const r = await finishCardUpdate(p, plan, sp.session_id ?? null)
      notice = r === 'ok' ? 'Thanks — your card is updated.' : null
      problem = r === 'ok' ? null : 'Your new card is saved, but the payment still didn’t go through. Please check with your bank or try another card.'
    } catch (e) {
      problem = e instanceof PlanError ? e.message : 'Something went wrong — please try again.'
    }
    plan = (await planByToken(p, token))!
  }
  const ins = [...(plan.instalments ?? [])].sort((a, b) => a.n - b.n)
  const t = planTotals(ins)
  const next = ins.find((i) => i.status === 'scheduled' || i.status === 'failed')
  const owing = ins.some((i) => i.status === 'failed' || i.status === 'overdue')
  const open = plan.status !== 'completed' && plan.status !== 'cancelled' && t.remaining > 0
  return (
    <div className="container-x max-w-2xl py-14" data-plan={plan.status}>
      <p className="eyebrow !text-brand">Payment plan</p>
      <h1 className="mt-2 font-[family-name:var(--font-barlow)] text-4xl font-extrabold uppercase">{plan.playerName}</h1>
      <p className="mt-2 text-muted">{plan.program ?? 'Rowville Eagles registration'} · {plan.frequency === 'monthly' ? 'monthly' : 'fortnightly'} · no extra fees</p>
      {notice && <p role="status" className="mt-6 rounded-xl border border-emerald-500/50 bg-emerald-500/10 p-4 font-semibold">{notice}</p>}
      {problem && <p role="alert" className="mt-6 rounded-xl border border-red-500/50 p-4 text-red-700">{problem}</p>}
      {owing && !problem && <p className="mt-6 rounded-xl border border-amber-500/60 bg-amber-500/10 p-4" data-owing>A payment didn’t go through. Please update your card below and we’ll take it straight away.</p>}
      <dl className="mt-6 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border border-line p-3"><dt className="text-xs text-muted">Total</dt><dd className="text-lg font-semibold">{formatAUD(t.total)}</dd></div>
        <div className="rounded-xl border border-line p-3"><dt className="text-xs text-muted">Paid</dt><dd className="text-lg font-semibold" data-paid>{formatAUD(t.paid)}</dd></div>
        <div className="rounded-xl border border-line p-3"><dt className="text-xs text-muted">Left to pay</dt><dd className="text-lg font-semibold" data-remaining>{formatAUD(t.remaining)}</dd></div>
      </dl>
      {plan.status === 'completed' ? <p className="mt-4 font-semibold text-emerald-700" data-complete>All paid — thank you!</p> : next ? <p className="mt-4" data-next>Next payment: <strong>{formatAUD(next.amount)}</strong> on {formatDate(next.status === 'failed' && next.nextAttemptAt ? next.nextAttemptAt : next.dueAt, { weekday: 'long', day: 'numeric', month: 'long' })}</p> : null}
      <table className="mt-6 w-full text-sm" aria-label="Payments">
        <tbody className="divide-y divide-line">
          {ins.map((i) => (
            <tr key={i.n} data-instalment={i.n} data-status={i.status}>
              <td className="py-2">Payment {i.n}</td>
              <td className="py-2">{formatDate(i.dueAt, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
              <td className="py-2">{STATUS[i.status] ?? i.status}</td>
              <td className="py-2 text-right font-semibold">{formatAUD(i.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {open && (
        <div className="mt-8 flex flex-wrap gap-3">
          <form action={updateCard}><input type="hidden" name="token" value={token} /><button className="rounded-full bg-brand px-5 py-3 font-semibold text-white">Update card</button></form>
          <form action={payOff}><input type="hidden" name="token" value={token} /><button className="rounded-full border border-line px-5 py-3 font-semibold">Pay the remaining {formatAUD(t.remaining)} now</button></form>
        </div>
      )}
      <p className="mt-8 text-sm text-muted">Questions? Reply to any of our emails or call 0495 101 515.</p>
    </div>
  )
}
