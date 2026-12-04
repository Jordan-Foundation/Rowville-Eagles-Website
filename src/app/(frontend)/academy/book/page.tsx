import type { Metadata } from 'next'
import Link from 'next/link'
import { payload, formatDate } from '@/lib/payload'
import { currentUser } from '@/lib/auth'
import { AcademyBackdrop } from '@/components/AcademyBackdrop'
import { nudgeOpenPrograms } from '@/academy/release-service'
import { loadFlow } from '@/academy/terms/book-flow'
import { BookFlow } from './BookFlow'
import { NotifyForm } from './NotifyForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Book Academy training',
  description: 'Book Rowville Foundation Academy term training: choose 1 or 2 sessions a week and your days.',
}

const day = (iso?: string | null) => (iso ? formatDate(iso, { weekday: 'short', day: 'numeric', month: 'long' }) : '')

/** Academy term booking: one question per screen (who, sessions a week, days, time, review and pay). */
export default async function AcademyBookPage({ searchParams }: { searchParams: Promise<{ term?: string; cancelled?: string }> }) {
  const sp = await searchParams
  const p = await payload()
  await nudgeOpenPrograms(p)
  const me = await currentUser()
  const data = await loadFlow(p, { slug: sp.term, user: me })
  const site = await p.findGlobal({ slug: 'site-settings', depth: 0 }).catch(() => null)
  const contactHref = site?.email ? `mailto:${site.email}` : '/academy'

  return (
    <div data-brand="academy" data-page-brand="academy" className="relative min-h-[70vh] overflow-hidden">
      <AcademyBackdrop />
      <div className="container-x relative max-w-3xl py-12">
        <p className="eyebrow">Academy term</p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl">{data.term ? data.term.title : 'Academy training'}</h1>
        {data.term?.startDate && (
          <p className="mt-3 text-muted">{day(data.term.startDate)} – {day(data.term.endDate)} · {data.term.location}</p>
        )}
        {sp.cancelled && <p role="status" className="mt-4 rounded-sm border border-line px-4 py-3 text-sm">Payment cancelled — nothing was charged. You can book again below.</p>}
        {data.state === 'open' && data.otherTerms.length > 0 && (
          <p className="mt-3 text-sm">Also taking bookings: {data.otherTerms.map((t) => <Link key={t.slug} href={`/academy/book?term=${t.slug}`} className="mr-3 underline">{t.title}</Link>)}</p>
        )}
        <div className="mt-10">
          {data.state === 'open' ? (
            data.options.groups.length ? (
              <BookFlow data={data} contactHref={contactHref} />
            ) : (
              <p className="text-muted">Training times for this term are still being set — check back soon.</p>
            )
          ) : (
            <div className="rounded-sm border border-line bg-surface-2 p-7" data-closed>
              <h2 className="font-display text-3xl font-bold uppercase">{data.opensAt ? `Bookings open ${day(data.opensAt)}` : 'Bookings aren’t open yet'}</h2>
              <p className="mt-3 text-muted">Leave your email and we’ll let you know as soon as you can book.</p>
              <NotifyForm program={data.term?.id ?? null} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
