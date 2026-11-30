'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * "Select all" for a form's player checkboxes (`input[name=ids]`). Ticks or clears every player shown,
 * shows a part-tick when only some are ticked, and keeps a count of how many are ticked.
 */
export function SelectAll({ label = 'Select all', showCount = false }: { label?: string; showCount?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  const [state, setState] = useState({ ticked: 0, total: 0 })
  const boxes = () => Array.from(ref.current?.closest('form')?.querySelectorAll<HTMLInputElement>('input[type=checkbox][name=ids]') ?? [])

  useEffect(() => {
    const form = ref.current?.closest('form')
    if (!form) return
    const sync = () => {
      const all = boxes()
      const ticked = all.filter((b) => b.checked).length
      if (ref.current) {
        ref.current.checked = all.length > 0 && ticked === all.length
        ref.current.indeterminate = ticked > 0 && ticked < all.length
      }
      setState({ ticked, total: all.length })
    }
    sync()
    form.addEventListener('change', sync)
    return () => form.removeEventListener('change', sync)
  }, [])

  return (
    <label className="inline-flex items-center gap-2">
      <input
        ref={ref}
        type="checkbox"
        aria-label={showCount ? undefined : label}
        data-select-all
        disabled={state.total === 0}
        onChange={(e) => {
          const on = e.currentTarget.checked
          for (const b of boxes()) b.checked = on
          e.currentTarget.closest('form')?.dispatchEvent(new Event('change', { bubbles: true }))
        }}
      />
      {showCount && <span data-ticked={state.ticked}>{label}{state.ticked ? ` (${state.ticked} ticked)` : ''}</span>}
    </label>
  )
}
