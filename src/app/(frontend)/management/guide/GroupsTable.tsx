'use client'

import { useState } from 'react'

type Range = { min: number; max: number } | null
export type GroupRowData = { key: string; label: string; years: string; price1: string; price2: string; one: Range; two: Range }

const input = 'min-h-10 w-full border border-line bg-surface px-2 text-sm'

const total = (price: string, r: Range) => {
  const n = Number(price.replace(/[$,\s]/g, ''))
  if (!r || price.trim() === '' || !Number.isFinite(n)) return null
  const f = (x: number) => `$${(Math.round(x * n * 100) / 100).toLocaleString('en-AU', { maximumFractionDigits: 2 })}`
  return r.min === r.max ? `${f(r.min)} (${r.min} sessions)` : `${f(r.min)}–${f(r.max)} (${r.min}–${r.max} sessions)`
}

/** The age groups table: one row per group, live term totals from the sessions on its training days. */
export function GroupsTable({ rows: initial, perWeek: initialPerWeek }: { rows: GroupRowData[]; perWeek: string }) {
  const [rows, setRows] = useState(initial.length ? initial : [{ key: '', label: '', years: '', price1: '', price2: '', one: null, two: null }])
  const [perWeek, setPerWeek] = useState(initialPerWeek)
  const set = (i: number, k: keyof GroupRowData, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const two = perWeek !== '1'
  return (
    <div className="space-y-3">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Sessions a week offered
        <select name="perWeek" value={perWeek} onChange={(e) => setPerWeek(e.target.value)} className="min-h-10 max-w-full border border-line bg-surface px-2 text-sm">
          <option value="1-2">1 or 2 a week</option>
          <option value="1">1 a week only (in season)</option>
        </select>
      </label>
      <div className="relative overflow-x-auto border border-line">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="px-2 py-2 font-medium">Age group</th>
              <th className="px-2 py-2 font-medium">Years of birth</th>
              <th className="px-2 py-2 font-medium">1 a week ($/session)</th>
              {two && <th className="px-2 py-2 font-medium">2 a week ($/session)</th>}
              <th className="px-2 py-2 font-medium">Term total</th>
              <th className="px-2 py-2 font-medium"><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => {
              const t1 = total(r.price1, r.one)
              const t2 = two ? total(r.price2 || r.price1, r.two) : null
              return (
                <tr key={i} data-group-row={r.label || `new-${i}`}>
                  <td className="px-2 py-2 align-top">
                    <input type="hidden" name="key" value={r.key} />
                    {/* 1 a week only: the 2-a-week price is kept as it was (inside a cell — a <tr> can't hold an input) */}
                    {!two && <input type="hidden" name="price2" value={r.price2} />}
                    <input name="label" value={r.label} onChange={(e) => set(i, 'label', e.target.value)} placeholder="U7" aria-label={`Age group ${i + 1} name`} className={input} />
                  </td>
                  <td className="px-2 py-2 align-top"><input name="years" value={r.years} onChange={(e) => set(i, 'years', e.target.value)} placeholder="2020, 2021" aria-label={`${r.label || `Age group ${i + 1}`} years of birth`} className={input} /></td>
                  <td className="px-2 py-2 align-top"><input name="price1" value={r.price1} onChange={(e) => set(i, 'price1', e.target.value)} inputMode="decimal" placeholder="25" aria-label={`${r.label || `Age group ${i + 1}`} price 1 a week`} className={input} /></td>
                  {two ? <td className="px-2 py-2 align-top"><input name="price2" value={r.price2} onChange={(e) => set(i, 'price2', e.target.value)} inputMode="decimal" placeholder="20" aria-label={`${r.label || `Age group ${i + 1}`} price 2 a week`} className={input} /></td> : null}
                  <td className="px-2 py-2 align-top text-xs" data-group-total={r.label}>
                    {!r.key || (!r.one && !r.two) ? <span className="text-muted">Add training times to see the total</span> : (
                      <>
                        <p>1 a week: {t1 ?? <span className="text-muted">add a price</span>}</p>
                        {two && <p>2 a week: {r.two ? (t2 ?? <span className="text-muted">add a price</span>) : <span className="text-muted">needs Mon & Wed or Tue & Thu</span>}</p>}
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2 align-top"><label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" name="remove" value={i} /> Remove</label></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => setRows((rs) => [...rs, { key: '', label: '', years: '', price1: rs.at(-1)?.price1 ?? '', price2: rs.at(-1)?.price2 ?? '', one: null, two: null }])} className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]">+ Add an age group</button>
    </div>
  )
}
