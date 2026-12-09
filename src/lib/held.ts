import type { Payload } from 'payload'
import { isQuietHour } from './cron-context'

/** Messages held overnight (see cron-context holdUntil): stored here, sent from 9am by the 5-minute job. */
export async function holdMessage(p: Payload, channel: 'email' | 'sms' | 'push', summary: string, data: Record<string, unknown>, until: Date, source: string) {
  await p.create({ collection: 'held-messages', overrideAccess: true, data: { channel, summary: summary.slice(0, 200), sendAfter: until.toISOString(), source, data } })
}

/** Send everything due (oldest first). Each one is removed before it's sent, so two runs can't send it twice. */
export async function releaseHeld(p: Payload, now = new Date(), deadline = Date.now() + 60_000) {
  if (isQuietHour(now)) return { sent: 0, waiting: true }
  const { docs } = await p.find({ collection: 'held-messages', where: { sendAfter: { less_than_equal: now.toISOString() } }, sort: 'sendAfter', limit: 200, depth: 0, overrideAccess: true, pagination: false })
  let sent = 0
  for (const m of docs) {
    if (Date.now() > deadline) break
    const gone = await p.delete({ collection: 'held-messages', where: { id: { equals: m.id } }, overrideAccess: true, depth: 0 })
    if (!gone.docs.length) continue
    const d = m.data as Record<string, unknown>
    try {
      if (m.channel === 'email') {
        const { sendEmail } = await import('./email')
        const attachments = (d.attachments as { filename: string; content: string }[] | undefined)?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, 'base64') }))
        await sendEmail(p, { ...(d as unknown as Parameters<typeof sendEmail>[1]), ...(attachments ? { attachments } : {}) })
      } else if (m.channel === 'sms') {
        const { sendSms } = await import('./sms')
        await sendSms(p, d as never)
      } else {
        const { notifyUser } = await import('./app-install')
        await notifyUser(p, d.userId as number, d.type as never, d.msg as never)
      }
      sent++
    } catch (e) {
      p.logger.error({ err: e, msg: `Held ${m.channel} ${m.id} couldn’t be sent` })
    }
  }
  return { sent }
}
