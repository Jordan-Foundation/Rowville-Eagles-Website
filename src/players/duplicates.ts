/**
 * Spotting player records that are the same child (pure; unit tested). Records get duplicated when two parents each
 * add the child, or a name is typed slightly differently. Nothing is merged: lists show one row per child.
 *
 * Same child = same date of birth (a day either way, for time-zone slips) and same surname, and the first names match
 * (ignoring case, spaces, accents and punctuation) or one is the short form of the other (Sam / Samuel);
 * or the same exact date of birth and first name with a surname that's a typo or part of a double-barrelled one.
 * Pairs Management marked "not the same child" are never matched.
 */

export type ChildRecord = { id: number; firstName: string; lastName: string; dateOfBirth?: string | null; distinctFrom?: unknown }

export const normName = (s?: string | null) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')

/** The birthday as YYYY-MM-DD (dates are stored as midnight in Melbourne or UTC, so noon is safe either way). */
export const dobDay = (d?: string | null) => (d ? new Date(new Date(d).getTime() + 12 * 3_600_000).toISOString().slice(0, 10) : '')
const dayNo = (d?: string | null) => (d ? Math.round(Date.parse(dobDay(d)) / 86_400_000) : NaN)

/** Edit distance of at most 1 (one letter added, dropped or changed). */
function oneEdit(a: string, b: string) {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0, j = 0, edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++edits > 1) return false
    if (a.length > b.length) i++
    else if (b.length > a.length) j++
    else { i++; j++ }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

const shortForm = (a: string, b: string) => a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))
const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter(Boolean) : [])
export const markedDistinct = (a: ChildRecord, b: ChildRecord) => ids(a.distinctFrom).includes(b.id) || ids(b.distinctFrom).includes(a.id)

export function sameChild(a: ChildRecord, b: ChildRecord): boolean {
  if (a.id === b.id) return true
  const da = dayNo(a.dateOfBirth), db = dayNo(b.dateOfBirth)
  if (isNaN(da) || isNaN(db) || Math.abs(da - db) > 1) return false
  if (markedDistinct(a, b)) return false
  const fa = normName(a.firstName), fb = normName(b.firstName), la = normName(a.lastName), lb = normName(b.lastName)
  if (!fa || !fb) return false
  if (la === lb && (fa === fb || shortForm(fa, fb))) return true
  if (da === db && fa === fb && la.length >= 3 && lb.length >= 3 && (oneEdit(la, lb) || la.includes(lb) || lb.includes(la))) return true
  return false
}

/** Groups of records that are the same child (only groups of 2+). Records are compared with those born a day either side. */
export function duplicateGroups<T extends ChildRecord>(records: T[]): T[][] {
  const parent = new Map<number, number>()
  const find = (x: number): number => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r }
  const byDay = new Map<number, T[]>()
  for (const r of records) {
    parent.set(r.id, r.id)
    const d = dayNo(r.dateOfBirth)
    if (!isNaN(d)) byDay.set(d, [...(byDay.get(d) ?? []), r])
  }
  for (const r of records) {
    const d = dayNo(r.dateOfBirth)
    if (isNaN(d)) continue
    for (const other of [...(byDay.get(d - 1) ?? []), ...(byDay.get(d) ?? [])]) {
      if (other.id !== r.id && sameChild(r, other)) parent.set(find(r.id), find(other.id))
    }
  }
  const groups = new Map<number, T[]>()
  for (const r of records) groups.set(find(r.id), [...(groups.get(find(r.id)) ?? []), r])
  return [...groups.values()].filter((g) => g.length > 1)
}

/** The record to use for a child: the highest score, then the most recently updated, then the oldest record. */
export function pickPrimary<T extends ChildRecord & { updatedAt?: string | null }>(group: T[], score: (r: T) => number = () => 0): T {
  return [...group].sort((a, b) => score(b) - score(a) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id - b.id)[0]
}
