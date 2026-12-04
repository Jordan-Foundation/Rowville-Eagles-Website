import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { payload, formatAUD, formatDate } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { AcademyBackdrop } from '@/components/AcademyBackdrop'
import { pickPage } from '@/academy/terms/year-flow'
import { PickForm } from './PickForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Choose training days', robots: { index: false } }

const DAY_SHORT: Record<string, string> = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' }
const longDay = (iso: string) => formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })

/** Full year: choose a later term's training day(s). */
export default async function PickPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string }> }) {
  const { id } = await params
  const { done } = await searchParams
  const user = await currentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/account/academy/pick/${id}`)}`)
  const data = await pickPage(await payload(), Number(id), user.id)
  if (!data) notFound()
  const first = data.reg.player.firstName
  const two = data.rows.length === 2
  const slot = (r: (typeof data.rows)[number]) => (r.slot && typeof r.slot === 'object' ? r.slot : null)

  return (
    <div data-brand="academy" data-page-brand="academy" className="relative min-h-[70vh] overflow-hidden">
      <AcademyBackdrop />
      <div className="container-x relative max-w-2xl py-12">
        <Link href="/account" className="text-sm text-muted hover:text-ink">← My account</Link>
        <p className="eyebrow mt-6">Full year · {data.program.title}</p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl">{first}’s {two ? 'days' : 'day'}</h1>
        {data.state === 'done' && (
          <div role="status" className="mt-8 rounded-sm border border-line bg-surface-2 p-6" data-picked>
            <p className="font-display text-2xl font-semibold uppercase">{done ? 'All set' : 'Already chosen'}</p>
            <p className="mt-2 text-muted">{first} is booked on {data.rows.map((r) => slot(r)?.weekday).filter(Boolean).join(' & ') || 'their training day'} for {data.program.title}{data.reg.yearPick === 'to-place' ? ' — we’ll email you the details shortly' : ''}. We’ve emailed you the dates.</p>
          </div>
        )}
        {data.state === 'early' && <p className="mt-8 text-muted">You can choose from {data.opens ? longDay(data.opens) : 'shortly before the term'} — we’ll email you then.</p>}
        {data.state === 'open' && (
          <>
            <p className="mt-4 text-muted">
              {two ? '2 sessions a week' : '1 session a week'}{data.program.startDate ? ` from ${longDay(data.program.startDate)}` : ''}. Please choose by <strong>{data.deadline ? longDay(data.deadline) : 'the start of term'}</strong> — after that we’ll keep {first} on the same day as last term where we can.
            </p>
            {data.choices.length ? (
              <PickForm
                reg={data.reg.id}
                options={data.choices.map((c) => ({
                  value: c.ids.join('+'),
                  title: c.slots.map((s) => (two ? DAY_SHORT[s.weekday] : s.weekday)).join(' & '),
                  detail: `${c.slots.map((s) => (two ? `${DAY_SHORT[s.weekday]} ${s.time}` : s.time)).join(' · ')} · ${c.sessions} sessions`,
                  credit: c.credit.sessions ? `${c.credit.sessions} fewer session${c.credit.sessions === 1 ? '' : 's'} than you paid for — ${formatAUD(c.credit.amount)} comes back as account credit` : null,
                }))}
              />
            ) : (
              <p className="mt-8 rounded-sm border border-line bg-surface-2 p-6">There aren’t any days with room for {first}’s age group right now — we’ll sort out a place and email you.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
