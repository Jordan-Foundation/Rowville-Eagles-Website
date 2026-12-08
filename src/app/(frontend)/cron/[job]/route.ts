import { timingSafeEqual } from 'crypto'
import { payload } from '@/lib/payload'
import { cronJobs, waitsForMorning } from '@/lib/cron-jobs'
import { sendContext } from '@/lib/cron-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

function authorised(req: Request) {
  const secret = process.env.CRON_SECRET
  const given = req.headers.get('authorization') ?? ''
  if (!secret) return false
  const expected = Buffer.from(`Bearer ${secret}`)
  const actual = Buffer.from(given)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/** Vercel Cron calls GET /cron/<group> with "Authorization: Bearer $CRON_SECRET". */
export async function GET(req: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!authorised(req)) return new Response('Unauthorized', { status: 401 })
  const { job } = await params
  // Tests only: pretend it's another time (never in production)
  const at = new URL(req.url).searchParams.get('now')
  ;(globalThis as { __cronNow?: Date }).__cronNow = process.env.NODE_ENV !== 'production' && at ? new Date(at) : undefined
  const group = cronJobs[job]
  if (!group) return new Response('Unknown job', { status: 404 })

  const p = await payload()
  const results: Record<string, unknown> = {}
  const started = Date.now()
  const now = (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()
  for (const [name, run] of Object.entries(group)) {
    // No automatic messages to families overnight (9pm–9am Melbourne): these jobs catch up at 9am
    if (waitsForMorning(job, name, now)) {
      results[name] = { skipped: 'quiet hours (9pm–9am Melbourne), runs from 9am' }
      continue
    }
    // Leave room before the 300s limit: anything not started now runs on the next call
    if (Date.now() - started > 240_000) {
      results[name] = { skipped: 'out of time — runs next time' }
      continue
    }
    try {
      results[name] = await sendContext.run({ kind: 'cron', group: job, name, now }, () => run(p))
    } catch (e) {
      p.logger.error({ err: e, msg: `cron ${job}/${name} failed` })
      results[name] = { error: e instanceof Error ? e.message : String(e) }
    }
  }
  return Response.json({ job, ranAt: new Date().toISOString(), results })
}
