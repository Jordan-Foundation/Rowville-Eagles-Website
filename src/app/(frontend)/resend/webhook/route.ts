import { payload } from '@/lib/payload'
import { recordDelivery, resendStatus, validWebhook } from '@/lib/email-status'

/**
 * Resend delivery reports (Resend → Webhooks → this URL, with email.delivered / bounced / complained /
 * delivery_delayed / opened / failed). Signed with RESEND_WEBHOOK_SECRET; without it this does nothing.
 */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) return new Response('Not set up', { status: 404 })
  const body = await req.text()
  const h = { id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature') }
  if (!validWebhook(secret, h, body)) return new Response('Forbidden', { status: 403 })
  let ev: { type?: string; data?: { email_id?: string; bounce?: { message?: string; subType?: string } } } = {}
  try { ev = JSON.parse(body) } catch { return new Response('Bad request', { status: 400 }) }
  const status = resendStatus(ev.type)
  const id = ev.data?.email_id
  if (status && id) {
    const detail = status === 'bounced' ? ['Bounced', ev.data?.bounce?.subType, ev.data?.bounce?.message].filter(Boolean).join(': ') : null
    await recordDelivery(await payload(), id, status, detail)
  }
  return new Response('ok')
}
