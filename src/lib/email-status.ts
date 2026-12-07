import { createHmac, timingSafeEqual } from 'crypto'
import type { Payload } from 'payload'

/**
 * Whether an email actually arrived. Resend tells us after sending (delivered, bounced…), either by
 * webhook (RESEND_WEBHOOK_SECRET set) or when we ask about one email. The Message log keeps the latest.
 */

export type DeliveryStatus = 'sent' | 'delivered' | 'opened' | 'delayed' | 'bounced' | 'complained' | 'failed'

/** A later event never takes a message backwards (e.g. "delivered" arriving after "opened"). */
const RANK: Record<string, number> = { sent: 1, delayed: 2, delivered: 3, opened: 4, bounced: 5, complained: 5, failed: 5 }
export function nextStatus(current: string | null | undefined, incoming: DeliveryStatus): DeliveryStatus | null {
  if (!current || !(current in RANK)) return incoming
  return RANK[incoming] > RANK[current] ? incoming : null
}

/** Resend's event names ("email.bounced" from a webhook, "bounced" as an email's last_event) → our status. */
export function resendStatus(event: string | null | undefined): DeliveryStatus | null {
  const e = String(event ?? '').replace(/^email\./, '')
  if (e === 'delivered') return 'delivered'
  if (e === 'opened' || e === 'clicked') return 'opened'
  if (e === 'delivery_delayed') return 'delayed'
  if (e === 'bounced') return 'bounced'
  if (e === 'complained') return 'complained'
  if (e === 'failed') return 'failed'
  return null
}

/** Webhooks are signed the Svix way: base64 HMAC-SHA256 of "id.timestamp.body" with the whsec_ secret. */
export function validWebhook(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, now = Date.now()) {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false
  if (Math.abs(now / 1000 - Number(h.timestamp)) > 5 * 60) return false
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const want = createHmac('sha256', key).update(`${h.id}.${h.timestamp}.${body}`).digest()
  return h.signature.split(' ').some((part) => {
    const sig = Buffer.from(part.replace(/^v1,/, ''), 'base64')
    return sig.length === want.length && timingSafeEqual(sig, want)
  })
}

const PROBLEM_TEXT: Record<string, string> = { bounced: 'Bounced (the address doesn’t accept email)', complained: 'Marked as spam', failed: 'Couldn’t be sent', delayed: 'Delivery delayed' }

/** Record what Resend says happened to an email (by its Resend id). */
export async function recordDelivery(p: Payload, providerId: string, status: DeliveryStatus, detail?: string | null) {
  const { docs } = await p.find({ collection: 'message-log', where: { providerId: { equals: providerId } }, limit: 5, depth: 0, overrideAccess: true, pagination: false })
  for (const m of docs) {
    const s = nextStatus(m.status, status)
    if (!s) continue
    await p.update({ collection: 'message-log', id: m.id, overrideAccess: true, data: { status: s, ...(['bounced', 'complained', 'failed', 'delayed'].includes(s) ? { error: (detail || PROBLEM_TEXT[s] || '').slice(0, 300) } : {}) } })
  }
}

/** Ask Resend about recent emails still showing just "sent" (used when someone opens a family's message log). */
export async function refreshEmailStatus(p: Payload, logs: { providerId?: string | null; status?: string | null; channel?: string | null; createdAt: string }[]) {
  const key = process.env.RESEND_API_KEY
  if (!key) return 0
  const now = Date.now()
  const todo = logs.filter((m) => m.channel === 'email' && m.providerId && ['sent', 'delayed', 'delivered'].includes(m.status ?? '') && now - Date.parse(m.createdAt) > 20_000 && now - Date.parse(m.createdAt) < 30 * 86_400_000).slice(0, 8)
  let changed = 0
  await Promise.all(todo.map(async (m) => {
    try {
      const r = await fetch(`https://api.resend.com/emails/${encodeURIComponent(m.providerId!)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(4000) })
      if (!r.ok) return
      const j = (await r.json()) as { last_event?: string }
      const s = resendStatus(j.last_event)
      if (s && nextStatus(m.status, s)) {
        await recordDelivery(p, m.providerId!, s)
        changed++
      }
    } catch { /* Resend unreachable or the key can only send: keep what we have */ }
  }))
  return changed
}
