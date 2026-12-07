/**
 * Wording for the "bookings are open" announcement of an age-group term (pure — unit tested):
 * the price line, a row per age group, and where families book.
 */
import { formatAUD } from '../../lib/format'
import { ageGroupsOf, usesAgeGroupPricing, type AgeGroupProgram } from './age-groups'

type Bookable = AgeGroupProgram & { slug?: string | null; type?: string | null; perWeek?: string | null }

/** "2016 & 2017", "2013, 2014 & 2015" */
export const bornIn = (years: number[]) => {
  const y = [...years].sort((a, b) => a - b).map(String)
  return y.length <= 1 ? (y[0] ?? '') : `${y.slice(0, -1).join(', ')} & ${y.at(-1)}`
}

const offersTwo = (p: Bookable) => (p.perWeek ?? '1-2') !== '1'

/** "$20–$25 a session by age group, less for 2 sessions a week" (null when the term isn't priced by age group). */
export function ageGroupPriceLine(p: Bookable) {
  if (!usesAgeGroupPricing(p)) return null
  const groups = ageGroupsOf(p).filter((g) => g.price1 != null)
  if (!groups.length) return 'Prices by age group'
  const ones = groups.map((g) => g.price1!)
  const [lo, hi] = [Math.min(...ones), Math.max(...ones)]
  const range = lo === hi ? formatAUD(lo) : `${formatAUD(lo)}–${formatAUD(hi)}`
  const cheaperTwice = offersTwo(p) && groups.some((g) => g.price2 != null && g.price2 < g.price1!)
  return `${range} a session${groups.length > 1 ? ' by age group' : ''}${cheaperTwice ? ', less for 2 sessions a week' : ''}`
}

/** Email rows: "U7 (born 2020 & 2021)" → "$20 a session · 2 a week: $17.50 a session". */
export function groupPriceRows(p: Bookable): [string, string][] {
  if (!usesAgeGroupPricing(p)) return []
  return ageGroupsOf(p)
    .filter((g) => g.price1 != null)
    .map((g) => [`${g.label} (born ${bornIn(g.birthYears)})`, `${formatAUD(g.price1!)} a session${offersTwo(p) && g.price2 != null && g.price2 !== g.price1 ? ` · 2 a week: ${formatAUD(g.price2)} a session` : ''}`])
}

/** Where families book: the card booking page for age-group terms, otherwise the program page. */
export const bookPath = (p: Bookable) => (p.type === 'academy-term' && usesAgeGroupPricing(p) ? `/academy/book?term=${p.slug}` : `/programs/${p.slug}`)
