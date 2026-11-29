'use client'

import { useEffect, useMemo, useState } from 'react'

type Item = { id: string; question: string; html: string; text: string }
type Category = { key: string; label: string; items: Item[] }

/** Search + one-open-at-a-time accordion. Each question has its own link (#name) that opens it. */
export function FaqList({ categories }: { categories: Category[] }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  // Open the question in the address bar (#name), and when the hash changes
  useEffect(() => {
    const fromHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1))
      if (!id) return
      setOpen(id)
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 50)
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [])

  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = useMemo(
    () => categories.map((c) => ({ ...c, items: c.items.filter((i) => terms.every((t) => `${i.question} ${i.text}`.toLowerCase().includes(t))) })).filter((c) => c.items.length),
    [categories, terms.join(' ')], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const count = shown.reduce((n, c) => n + c.items.length, 0)

  return (
    <div className="mt-10">
      <label className="block">
        <span className="sr-only">Search the FAQs</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the FAQs…" className="min-h-12 w-full rounded-xl border border-line bg-surface px-4" aria-label="Search the FAQs" />
      </label>
      {terms.length > 0 && <p className="mt-2 text-sm text-muted" role="status" data-results={count}>{count ? `${count} question${count === 1 ? '' : 's'} found` : 'No questions match — try another word, or contact us.'}</p>}
      {shown.map((c) => (
        <section key={c.key} className="mt-10" aria-label={c.label} data-category={c.key}>
          <h2 className="font-[family-name:var(--font-barlow)] text-2xl font-bold uppercase">{c.label}</h2>
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
            {c.items.map((i) => {
              const isOpen = open === i.id || terms.length > 0 && count <= 3
              return (
                <li key={i.id} id={i.id} className="scroll-mt-24" data-faq={i.id}>
                  <button type="button" aria-expanded={isOpen} aria-controls={`${i.id}-a`} onClick={() => setOpen(open === i.id ? null : i.id)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold">
                    <span>{i.question}</span>
                    <span aria-hidden="true" className={`text-xl transition-transform ${isOpen ? 'rotate-45' : ''}`}>+</span>
                  </button>
                  <div id={`${i.id}-a`} hidden={!isOpen} className="space-y-3 px-5 pb-5 text-muted [&_a]:font-semibold [&_a]:text-brand [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5">
                    <div dangerouslySetInnerHTML={{ __html: i.html }} />
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}${window.location.pathname}#${i.id}`
                        navigator.clipboard?.writeText(url).catch(() => null)
                        history.replaceState(null, '', `#${i.id}`)
                        setCopied(i.id)
                      }}
                      className="text-xs underline"
                    >
                      {copied === i.id ? 'Link copied' : 'Copy link to this question'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
