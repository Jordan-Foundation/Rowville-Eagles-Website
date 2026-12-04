import type { Payload } from 'payload'
import { emailLayout } from '../lib/email-templates'
import { sendEmail } from '../lib/email'
import { siteUrl } from '../lib/payments'
import { formatDate } from '../lib/format'
import { dueToOpen } from './release'

const q = { overrideAccess: true, depth: 0 } as const

/** Open every draft Academy term program whose opening time has come, and tell Management. */
export async function openDuePrograms(p: Payload, now = new Date()) {
  const { docs } = await p.find({ pagination: false, collection: 'programs', where: { type: { in: ['academy-term', 'toddler', 'academy-year'] }, status: { equals: 'draft' }, opensAt: { less_than_equal: now.toISOString() } }, limit: 50, ...q })
  const opened = docs.filter((x) => dueToOpen(x, now))
  for (const x of opened) await p.update({ collection: 'programs', id: x.id, data: { status: 'open' }, ...q })
  if (opened.length) {
    const { docs: people } = await p.find({ pagination: false, collection: 'users', where: { roles: { in: ['admin', 'committee'] } }, limit: 50, ...q })
    const html = emailLayout('academy', [{
      heading: opened.length === 1 ? `${opened[0].title} is open` : `${opened.length} Academy programs are open`,
      intro: `Registrations opened automatically: ${opened.map((x) => `${x.title}${x.startDate ? ` (starts ${formatDate(x.startDate, { day: 'numeric', month: 'short' })})` : ''}`).join(', ')}.`,
      cta: { label: 'Programs Overview', href: `${siteUrl()}/management/programs` },
    }])
    for (const u of people) await sendEmail(p, { to: u.email, subject: `Registrations open: ${opened.map((x) => x.title).join(', ')}`, html, sender: 'academy', userId: u.id })
  }
  const notified = await emailNotifyList(p, now).catch((e) => (p.logger.error({ err: e, msg: 'Notify-me emails failed' }), 0))
  return { opened: opened.length, notified }
}

/**
 * "Notify me" sign-ups from /academy/book: once a term is taking bookings, one email each (they asked for it,
 * so it isn't marketing). A sign-up for a particular term waits for that term.
 */
export async function emailNotifyList(p: Payload, now = new Date()) {
  const { docs: waiting } = await p.find({ pagination: false, collection: 'academy-notify', where: { notifiedAt: { exists: false } }, limit: 500, ...q })
  if (!waiting.length) return 0
  const { bookableTerms } = await import('./terms/book-flow')
  const open = await bookableTerms(p, now)
  if (!open.length) return 0
  let sent = 0
  for (const n of waiting) {
    const want = n.program ? open.find((t) => t.id === Number(n.program)) : open[0]
    if (!want && n.program) continue
    const term = want ?? open[0]
    const html = emailLayout('academy', [{
      heading: `${term.title} bookings are open`,
      intro: `You asked us to let you know — you can now book Foundation Academy training for ${term.title}${term.startDate ? ` (starts ${formatDate(term.startDate, { weekday: 'long', day: 'numeric', month: 'long' })})` : ''}. Places on each day are limited.`,
      cta: { label: 'Book now', href: `${siteUrl()}/academy/book?term=${term.slug}` },
    }])
    await sendEmail(p, { to: n.email, subject: `Bookings open: ${term.title}`, html, sender: 'academy' })
    await p.update({ collection: 'academy-notify', id: n.id, data: { notifiedAt: now.toISOString() }, ...q })
    sent++
  }
  return sent
}

let last = 0
/**
 * Also checked when people view programs (the scheduled job only runs daily), at most every 5 minutes:
 * open what's due now; send due announcements after the page has gone out.
 */
export async function nudgeOpenPrograms(p: Payload) {
  if (Date.now() - last < 5 * 60_000) return
  last = Date.now()
  await openDuePrograms(p).catch((e) => p.logger.error({ err: e, msg: 'Opening Academy programs failed' }))
  try {
    const { after } = await import('next/server')
    after(async () => { await (await import('./announcements')).runAnnouncements(p).catch((e) => p.logger.error({ err: e, msg: 'Announcements failed' })) })
  } catch { /* not in a request */ }
}
