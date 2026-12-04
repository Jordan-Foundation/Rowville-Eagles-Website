import Link from 'next/link'
import type { Metadata } from 'next'
import { formatAUD, formatDate } from '@/lib/payload'
import { groupLabel } from '@/lib/age-groups'
import { slotLabel, termQuote, yearsLabel } from '@/academy/terms/slots'
import { nightRate } from '@/academy/terms/service'
import { AcademyBackdrop } from '@/components/AcademyBackdrop'
import { loadTermRegistration } from './load'
import { PayButton } from './PayButton'
import { PromoNotice } from '@/promotions/PromoNotice'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Confirm your place', robots: { index: false } }

export default async function TermPayPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ t?: string; cancelled?: string }> }) {
  const [{ ref }, { t, cancelled }] = await Promise.all([params, searchParams])
  const data = await loadTermRegistration(ref, t)
  const club = data?.program.brand === 'club' // Mini Ballers is a Rowville Eagles program
  const shell = (body: React.ReactNode) => (
    <div data-brand={club ? undefined : 'academy'} data-page-brand={club ? undefined : 'academy'} className="relative min-h-[70vh] overflow-hidden">
      {!club && <AcademyBackdrop />}
      <div className="container-x relative max-w-4xl py-14">{body}</div>
    </div>
  )
  if (!data) {
    return shell(
      <>
        <h1 className="font-display text-4xl font-bold uppercase">Link not valid</h1>
        <p className="mt-4 text-muted">Please <Link href={`/login?next=/academy/terms/pay/${ref}`} className="font-semibold underline">log in to your account</Link>, or contact us.</p>
      </>,
    )
  }
  const { reg, program, slot, pairSlot } = data
  const nights = pairSlot ? 2 : 1
  const rate = nightRate(program, nights, slot)
  const quote = slot ? termQuote(slot, program, rate) : null
  const quote2 = pairSlot ? termQuote(pairSlot, program, rate) : null
  const sessions = quote?.sessions ?? []
  const total = Math.round(((quote?.total ?? 0) + (quote2?.total ?? 0)) * 100) / 100
  const by = reg.playingBirthYear ?? reg.birthYear
  const payable = slot && quote?.bookable && (!quote2 || quote2.bookable) && (reg.status === 'offered' || reg.status === 'pending_payment')

  return shell(
    <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
      <div>
        <p className="eyebrow">{program.title}</p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase sm:text-5xl">{reg.player.firstName} {reg.player.lastName}</h1>
      <div className="mt-6"><PromoNotice tone={club ? 'light' : 'dark'} targets={[{ kind: 'program', programId: program.id, programType: program.type }]} /></div>
        {cancelled && <p className="mt-6 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm">Payment was cancelled — nothing was charged.</p>}
        {reg.status === 'paid' ? (
          <p className="mt-6 rounded-sm border border-line bg-surface-2 p-6">All done — {reg.player.firstName}’s place is paid. <Link href="/account" className="font-semibold underline">Go to your account</Link></p>
        ) : !payable ? (
          <p className="mt-6 rounded-sm border border-line bg-surface-2 p-6 text-muted">
            {slot && quote && !quote.bookable && reg.status !== 'interest' ? 'This term is nearly over, so this place can’t be booked now. Please contact us about next term.' : reg.status === 'interest' ? 'We have your interest — we’ll email you as soon as a place is available.' : 'This place is no longer available. Please contact us if you have any questions.'}
          </p>
        ) : (
          <div className="mt-8 space-y-6">
            <dl className="panel grid gap-3 rounded-sm border border-line bg-surface-2 p-6 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">{pairSlot ? 'Night 1' : 'Training'}</dt><dd className="font-semibold">{slotLabel(slot!)}</dd></div>
              {pairSlot && <div><dt className="text-muted">Night 2</dt><dd className="font-semibold">{slotLabel(pairSlot)}</dd></div>}
              <div><dt className="text-muted">Age group</dt><dd className="font-semibold">{by ? groupLabel(by) : ''} · slot for {yearsLabel(slot!.birthYears)}</dd></div>
              {reg.status === 'offered' && reg.offerExpiresAt && <div><dt className="text-muted">Place held until</dt><dd className="font-semibold">{formatDate(reg.offerExpiresAt, { weekday: 'long', day: 'numeric', month: 'long' })}</dd></div>}
            </dl>
            <div>
              <h2 className="font-display text-xl font-semibold uppercase">{sessions.length + (quote2?.sessions.length ?? 0)} sessions left{pairSlot ? ' · 2 nights a week' : ''}</h2>
              <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                {[...sessions, ...(quote2?.sessions ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((s) => (
                  <li key={s.startsAt}>{formatDate(s.startsAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{s.moved ? ' (changed time)' : ''}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
      {payable && (
        <aside className="panel gloss-sheen h-fit rounded-sm border border-line bg-surface-2 p-7">
          {quote!.perSession !== null && <p className="text-sm text-muted">{quote!.count + (quote2?.count ?? 0)} sessions × {formatAUD(quote!.perSession)}</p>}
          <p className="text-sm text-muted">Total</p>
          <p className="mt-1 text-3xl font-bold">{formatAUD(total)}</p>
          <div className="mt-6"><PayButton refCode={reg.reference ?? ref} token={t} label={`Confirm and pay · ${formatAUD(total)}`} /></div>
          <p className="mt-3 text-center text-xs text-muted">Secure payment by Stripe</p>
        </aside>
      )}
    </div>,
  )
}
