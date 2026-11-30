import type { Payload } from 'payload'
import { esc } from '../lib/email-templates'
import { siteUrl } from '../lib/payments'

/** Attach up to this size; bigger booklets are linked only (email providers reject very large emails). */
export const MAX_ATTACH_BYTES = 15 * 1024 * 1024

export type Booklet = { title: string; filename: string; url: string; note: string; attachment: { filename: string; content: Buffer } | null }

const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${siteUrl()}${url.startsWith('/') ? '' : '/'}${url}`)

/** Pure: the paragraph added to a Successful outcome email (the sentence plus a link, in case the attachment is stripped). */
export function bookletHtml(b: Pick<Booklet, 'note' | 'url' | 'title'>) {
  return `<p>${esc(b.note)} <a href="${esc(b.url)}">Open the booklet (${esc(b.title)})</a></p>`
}

/**
 * The program booklet chosen in Trial settings, with the PDF ready to attach. Null when none is set.
 * If the file can't be fetched (or is too big) the email still links to it.
 */
export async function loadBooklet(p: Payload, o: { fetchFile?: boolean } = {}): Promise<Booklet | null> {
  const { trialSettings } = await import('./trial-group-service')
  const s = await trialSettings(p)
  if (!s.booklet) return null
  const doc = await p.findByID({ collection: 'documents', id: s.booklet, depth: 0, overrideAccess: true, disableErrors: true })
  if (!doc?.url) return null
  const url = absolute(doc.url)
  const filename = doc.filename || 'booklet.pdf'
  let attachment: Booklet['attachment'] = null
  if (o.fetchFile !== false && (doc.filesize ?? 0) <= MAX_ATTACH_BYTES) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
      if (res.ok) {
        const content = Buffer.from(await res.arrayBuffer())
        if (content.length <= MAX_ATTACH_BYTES) attachment = { filename, content }
      } else p.logger.warn(`Booklet ${url} returned ${res.status} — linking instead of attaching`)
    } catch (e) {
      p.logger.warn({ err: e, msg: `Couldn’t fetch the booklet ${url} — linking instead of attaching` })
    }
  }
  return { title: doc.title, filename, url, note: s.bookletNote, attachment }
}
