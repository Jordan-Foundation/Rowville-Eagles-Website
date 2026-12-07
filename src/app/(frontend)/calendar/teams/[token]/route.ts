import { payload } from '@/lib/payload'
import { icsFile } from '@/lib/ics'
import { siteBase } from '@/lib/seo'
import { fixtureEvents, fixtureRows, followedTeams, userByCalendarToken } from '@/fixtures/calendar'

export const dynamic = 'force-dynamic'

/** A person's private fixtures calendar (subscribe once on the phone; it updates itself): every team they follow. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const p = await payload()
  const user = await userByCalendarToken(p, (await params).token)
  if (!user) return new Response('Not found', { status: 404 })
  const rows = fixtureRows(await followedTeams(p, user), { from: new Date(Date.now() - 60 * 86_400_000) })
  return new Response(icsFile(fixtureEvents(rows, siteBase()), 'Team fixtures · Rowville'), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, no-store' } })
}
