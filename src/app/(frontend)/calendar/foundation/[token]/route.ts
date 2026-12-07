import { payload } from '@/lib/payload'
import { icsFile } from '@/lib/ics'
import { siteBase } from '@/lib/seo'
import { fixtureEvents, fixtureRows, foundationTeams, seesFoundation, userByCalendarToken } from '@/fixtures/calendar'

export const dynamic = 'force-dynamic'

/** Every Foundation Academy team's fixtures, for coaches and Management (checked each time it refreshes). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const p = await payload()
  const user = await userByCalendarToken(p, (await params).token)
  if (!user || !seesFoundation(user)) return new Response('Not found', { status: 404 })
  const rows = fixtureRows(await foundationTeams(p), { from: new Date(Date.now() - 60 * 86_400_000) })
  return new Response(icsFile(fixtureEvents(rows, siteBase()), 'Foundation fixtures · Rowville'), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, no-store' } })
}
