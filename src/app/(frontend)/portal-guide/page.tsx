import type { Metadata } from 'next'
import Link from 'next/link'
import { payload } from '@/lib/payload'
import { plainText, simpleMarkdown } from '@/lib/simple-markdown'
import { ensureStarterGuide, featuresOn } from '@/site/guide'
import type { GuideFeature } from '@/site/guide-content'
import { PrintButton } from '../account/reports/[id]/PrintButton'
import { GuideView } from './GuideView'

export const revalidate = 300
export const metadata: Metadata = {
  title: 'How to use the player portal',
  description: 'A step-by-step guide for parents and players: signing in, the app, bookings, payments, teams, Foundation+ and more.',
}

/** The portal guide (public, so new families can read it before joining). Sections are edited in the admin. */
export default async function PortalGuidePage() {
  const p = await payload()
  await ensureStarterGuide(p)
  const [on, { docs }] = await Promise.all([featuresOn(p), p.find({ collection: 'guide-sections', where: { hidden: { not_equals: true } }, sort: 'order', limit: 100, depth: 0, pagination: false })])
  const sections = docs
    .filter((s) => on[(s.feature ?? 'none') as GuideFeature])
    .map((s, i) => ({ slug: s.slug, title: `${i + 1}. ${s.title}`, html: simpleMarkdown(s.body), text: plainText(s.body) }))
  return (
    <>
      <style>{`@media print {
        .site-header, .site-footer, [data-guide-toc], [data-guide-search], .no-print { display: none !important; }
        [data-guide-section] { display: block !important; break-inside: auto; }
        [data-guide-section] h2 { break-after: avoid; }
        [data-guide-section] figure { break-inside: avoid; }
        body { background: #fff !important; color: #000 !important; }
        @page { margin: 14mm; }
      }`}</style>
      <section className="pitch-lines bg-[#0f2a55] text-white">
        <div className="container-x py-14 md:py-16">
          <p className="eyebrow">Help</p>
          <h1 className="mt-3 font-[family-name:var(--font-barlow)] text-4xl font-extrabold uppercase leading-none sm:text-6xl">How to use the player portal</h1>
          <p className="mt-4 max-w-2xl text-lg text-white/75">Everything families can do in the portal, step by step. Questions? See the <Link href="/about/faqs" className="underline">FAQs</Link> or message us.</p>
          <div className="mt-6 no-print"><PrintButton /></div>
        </div>
      </section>
      <GuideView sections={sections} />
    </>
  )
}
