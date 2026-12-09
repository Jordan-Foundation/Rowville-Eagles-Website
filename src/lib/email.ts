import { mkdir, writeFile } from 'fs/promises'
import path from 'path'
import type { Payload, PayloadRequest } from 'payload'

export type Sender = 'club' | 'academy'

const from = (s: Sender) =>
  s === 'academy'
    ? process.env.EMAIL_FROM_ACADEMY || 'Foundation Academy <academy@rowvilleeagles.com.au>'
    : process.env.EMAIL_FROM_CLUB || 'Rowville Eagles FC <hello@rowvilleeagles.com.au>'

/**
 * Sends via Resend when RESEND_API_KEY is set. Otherwise (local dev / not yet configured) the email is
 * written to ./.outbox as an HTML file so it can be previewed, and nothing is sent.
 */
/**
 * Plain-text version of an HTML email. Sending HTML with an empty text part is a common spam signal,
 * so every email gets a readable text alternative (links shown as "Label: URL").
 */
export function htmlToText(html: string) {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '$1\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, '').trim()
      const url = href.replace(/&amp;/g, '&')
      return text && text !== url ? `${text}: ${url}` : url
    })
    .replace(/<\/(h1|p|tr|table)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/td>\s*<td[^>]*>/gi, ': ')
    .replace(/<hr[^>]*>/gi, '\n----\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

type SendOptions = {
  to: string
  subject: string
  html: string
  sender: Sender
  replyTo?: string
  /** service (default) or marketing. Marketing must go through sendMarketing(). */
  kind?: 'service' | 'marketing'
  headers?: Record<string, string>
  /** Files to attach (e.g. the weekly pay spreadsheet). */
  attachments?: { filename: string; content: Buffer }[]
  /** Display name instead of the sender's usual one (same address), e.g. "Rowville Foundation Academy". */
  fromName?: string
  userId?: number
  req?: PayloadRequest
  /** Also send a phone notification to `userId` (title = the subject) — used for coach emails. */
  push?: { type: 'reminders' | 'changes' | 'teams' | 'openings' | 'messages' | 'progress'; url: string; body: string; tag?: string }
}

async function logEmail(payload: Payload, opts: SendOptions, status: 'sent' | 'failed' | 'not-configured' | 'skipped-opted-out', error?: string, providerId?: string) {
  try {
    await payload.create({
      collection: 'message-log',
      overrideAccess: true,
      req: opts.req,
      data: { to: opts.to, subject: opts.subject, kind: opts.kind ?? 'service', sender: opts.sender, userId: opts.userId, status, error: error?.slice(0, 300), providerId },
    })
  } catch (e) {
    payload.logger.error({ err: e, msg: 'Could not write message log' })
  }
}

/**
 * Sends via Resend when RESEND_API_KEY is set. Otherwise (local dev / not yet configured) the email is
 * written to ./.outbox as an HTML file so it can be previewed, and nothing is sent.
 */
export async function sendEmail(payload: Payload, opts: SendOptions): Promise<boolean> {
  // Families hear from us 9am–9pm: something automatic overnight (e.g. a Stripe renewal) waits for 9am…
  const { blockedOvernight, holdUntil } = await import('./cron-context')
  const hold = holdUntil()
  if (hold) {
    const { holdMessage } = await import('./held')
    const { req: _req, attachments, ...rest } = opts
    await holdMessage(payload, 'email', `${opts.to}: ${opts.subject}`, { ...rest, ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64') })) } : {}) }, hold.until, hold.source)
    return true
  }
  // …and the safety net: scheduled jobs should have waited for the morning
  const blocked = blockedOvernight()
  if (blocked) {
    payload.logger.error(`[email held back] ${blocked} tried to email ${opts.to} during quiet hours: ${opts.subject}`)
    await logEmail(payload, opts, 'failed', 'Not sent: automatic message during quiet hours (9pm–9am)')
    return false
  }
  if (opts.push && opts.userId) {
    const { notifyUser } = await import('./app-install') // lazy: avoids an import cycle
    await notifyUser(payload, opts.userId, opts.push.type, { title: opts.subject, body: opts.push.body.slice(0, 180), url: opts.push.url, tag: opts.push.tag }).catch(() => 0)
  }
  const text = htmlToText(opts.html)
  const fromHeader = opts.fromName ? `${opts.fromName.replace(/[<>"]/g, '')} <${from(opts.sender).match(/<([^>]+)>/)?.[1] ?? from(opts.sender)}>` : from(opts.sender)
  if (process.env.RESEND_API_KEY) {
    const attempt = () => payload.sendEmail({ to: opts.to, from: fromHeader, subject: opts.subject, html: opts.html, text, replyTo: opts.replyTo, headers: opts.headers, ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) })
    try {
      let res: unknown
      try {
        res = await attempt()
      } catch (e) {
        // Resend allows a few emails a second — wait and try once more when it says "too many requests"
        if (!/429|rate|too many/i.test(e instanceof Error ? e.message : String(e))) throw e
        await new Promise((r) => setTimeout(r, 1200))
        res = await attempt()
      }
      // Resend's id for the email, so we can tell later whether it was delivered or bounced
      const id = res && typeof res === 'object' && 'id' in res && typeof res.id === 'string' ? res.id : undefined
      await logEmail(payload, opts, 'sent', undefined, id)
      return true
    } catch (e) {
      payload.logger.error({ err: e, msg: `Email to ${opts.to} failed: ${opts.subject}` })
      await logEmail(payload, opts, 'failed', e instanceof Error ? e.message : String(e))
      return false
    }
  }
  payload.logger.info(`[email not sent — no RESEND_API_KEY] to=${opts.to} subject="${opts.subject}"`)
  await logEmail(payload, opts, 'not-configured')
  if (process.env.NODE_ENV !== 'production') {
    const dir = path.resolve(process.cwd(), '.outbox')
    await mkdir(dir, { recursive: true })
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${opts.subject.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.html`
    const head = [`to: ${opts.to}`, `from: ${fromHeader}`, `kind: ${opts.kind ?? 'service'}`, ...Object.entries(opts.headers ?? {}).map(([k, v]) => `${k}: ${v}`)]
    await writeFile(path.join(dir, name), `<!-- ${head.join(' | ')} -->\n${opts.html}`)
    await writeFile(path.join(dir, name.replace(/\.html$/, '.txt')), text)
    for (const a of opts.attachments ?? []) await writeFile(path.join(dir, `${name.replace(/\.html$/, '')}--${a.filename}`), a.content)
  }
  return true
}
