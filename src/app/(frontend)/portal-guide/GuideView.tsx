'use client'

import { useEffect, useState } from 'react'

type Section = { slug: string; title: string; html: string; text: string }

/** Sticky contents (collapsible on a phone), search, and every section with its own link and "Back to top". */
export function GuideView({ sections }: { sections: Section[] }) {
  const [q, setQ] = useState('')
  const [tocOpen, setTocOpen] = useState(false)
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = sections.filter((s) => terms.every((t) => `${s.title} ${s.text}`.toLowerCase().includes(t)))

  // Arriving at /portal-guide#section: make sure it's in view once the page has drawn
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60)
  }, [])

  const toc = (
    <ol className="space-y-1 text-sm">
      {sections.map((s) => (
        <li key={s.slug}><a href={`#${s.slug}`} onClick={() => setTocOpen(false)} className="block py-1 text-muted hover:text-ink">{s.title}</a></li>
      ))}
    </ol>
  )
  return (
    <div id="top" className="container-x grid gap-10 py-10 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Guide contents" data-guide-toc className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
        <button type="button" onClick={() => setTocOpen((o) => !o)} aria-expanded={tocOpen} className="flex w-full items-center justify-between rounded-xl border border-line px-4 py-3 font-semibold lg:hidden">
          Contents <span aria-hidden="true">{tocOpen ? '−' : '+'}</span>
        </button>
        <div className={`${tocOpen ? 'block' : 'hidden'} mt-3 lg:mt-0 lg:block`}>
          <p className="mb-2 hidden text-xs font-semibold uppercase tracking-[0.2em] text-muted lg:block">Contents</p>
          {toc}
        </div>
      </nav>
      <div className="min-w-0">
        <label className="block" data-guide-search>
          <span className="sr-only">Search the guide</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the guide, e.g. password, shirt number, refund…" aria-label="Search the guide" className="min-h-12 w-full rounded-xl border border-line bg-surface px-4" />
        </label>
        {terms.length > 0 && <p className="mt-2 text-sm text-muted" role="status" data-guide-results={shown.length}>{shown.length ? `${shown.length} section${shown.length === 1 ? '' : 's'} found` : 'Nothing found — try another word, or see the FAQs.'}</p>}
        {sections.map((s) => (
          <section
            key={s.slug}
            id={s.slug}
            data-guide-section={s.slug}
            hidden={!shown.includes(s)}
            className="scroll-mt-24 border-b border-line py-10 [&_a]:font-semibold [&_a]:text-brand [&_a]:underline [&_figcaption]:mt-2 [&_figcaption]:text-center [&_figcaption]:text-xs [&_figcaption]:text-muted [&_figure]:mx-auto [&_figure]:my-6 [&_figure]:max-w-xs [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-semibold [&_img]:rounded-2xl [&_img]:border [&_img]:border-line [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-6 [&_p]:my-3 [&_strong]:text-ink [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6"
          >
            <h2 className="font-[family-name:var(--font-barlow)] text-3xl font-bold uppercase">
              <a href={`#${s.slug}`} className="!text-ink !no-underline">{s.title}</a>
            </h2>
            <div className="text-muted" dangerouslySetInnerHTML={{ __html: s.html }} />
            <p className="no-print mt-6 text-sm"><a href="#top">Back to top ↑</a></p>
          </section>
        ))}
      </div>
    </div>
  )
}
