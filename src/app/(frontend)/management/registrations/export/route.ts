import { managementOrNull } from '@/lib/management'
import { payload } from '@/lib/payload'
import { csvFilename, toCsv } from '@/lib/csv'
import { CSV_HEADERS, csvRow, eaglesPaid, filterRows, rfaPaid } from '@/registrations/paid'

export const dynamic = 'force-dynamic'

/** The Paid registrations list (with the page's filters) as CSV. Management only. */
export async function GET(req: Request) {
  if (!(await managementOrNull())) return new Response('Management only', { status: 403 })
  const sp = new URL(req.url).searchParams
  const tab = sp.get('tab') === 'rfa' ? 'rfa' : 'eagles'
  const p = await payload()
  const all = tab === 'rfa' ? await rfaPaid(p) : await eaglesPaid(p)
  const season = sp.get('season') === 'all' ? null : Number(sp.get('season')) || null
  const rows = filterRows(all, { season, what: sp.get('what') || undefined, team: sp.get('team') || undefined, q: sp.get('q') || undefined })
  return new Response(toCsv(CSV_HEADERS, rows.map(csvRow)), { headers: { 'cache-control': 'private, no-store', 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csvFilename(tab === 'rfa' ? 'paid-rfa-tournament-places' : 'paid-eagles-registrations')}"` } })
}
