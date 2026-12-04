'use client'

import { useState } from 'react'

/** A read-only link with a Copy button. */
export function CopyText({ value, label = 'Copy link' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label="Link" className="min-h-10 w-full max-w-md border border-line bg-surface px-2 text-sm" data-copy-value />
      <button
        type="button"
        onClick={async () => {
          try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* the field is selectable */ }
        }}
        className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]"
      >
        {copied ? 'Copied' : label}
      </button>
    </span>
  )
}
