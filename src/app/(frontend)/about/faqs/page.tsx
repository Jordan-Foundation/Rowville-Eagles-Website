import type { Metadata } from 'next'
import Link from 'next/link'
import { payload } from '@/lib/payload'
import { plainText, simpleMarkdown } from '@/lib/simple-markdown'
import { ensureStarterFaqs, FAQ_CATEGORIES, needsFilling } from '@/site/faqs'
import { FaqList } from './FaqList'

export const revalidate = 300
export const metadata: Metadata = {
  title: 'FAQs',
  description: 'Answers to common questions about the Rowville Eagles, the Foundation Academy, the player portal, payments and referrals.',
}

/** About Us → FAQs: questions by category (edited in the admin under Club → FAQs). */
export default async function FaqsPage() {
  const p = await payload()
  await ensureStarterFaqs(p)
  const { docs } = await p.find({ collection: 'faqs', where: { hidden: { not_equals: true } }, sort: 'order', limit: 500, depth: 0, pagination: false })
  const live = docs.filter((f) => !needsFilling(f.answer))
  const categories = FAQ_CATEGORIES.map((c) => ({
    key: c.value,
    label: c.label,
    items: live.filter((f) => f.category === c.value).map((f) => ({ id: f.slug || String(f.id), question: f.question, html: simpleMarkdown(f.answer), text: plainText(f.answer) })),
  })).filter((c) => c.items.length)
  return (
    <>
      <section className="pitch-lines bg-[#0f2a55] text-white">
        <div className="container-x py-16 md:py-20">
          <p className="eyebrow">About us</p>
          <h1 className="mt-3 font-[family-name:var(--font-barlow)] text-5xl font-extrabold uppercase leading-none sm:text-7xl">FAQs</h1>
          <p className="mt-5 max-w-xl text-lg text-white/75">Answers to the questions families ask us most.</p>
        </div>
      </section>
      <section className="container-x max-w-3xl py-12">
        <Link href="/portal-guide" className="flex items-center justify-between gap-4 rounded-2xl border-2 border-accent bg-accent/10 p-5 hover:bg-accent/20" data-guide-card>
          <span>
            <span className="block text-lg font-semibold">New to the portal? Read the guide.</span>
            <span className="block text-sm text-muted">Step by step: signing in, the app on your phone, bookings, payments and more.</span>
          </span>
          <span aria-hidden="true" className="text-2xl">→</span>
        </Link>
        <FaqList categories={categories} />
      </section>
    </>
  )
}
