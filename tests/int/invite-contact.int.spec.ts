import { createHmac } from 'crypto'
import { describe, expect, it } from 'vitest'
import { nextStatus, resendStatus, validWebhook } from '@/lib/email-status'
import { commsIssues, familyLog, sentSince, type Contact, type LogRow } from '@/tournaments/contact'

const mum: Contact = { id: 1, firstName: 'Ana', lastName: 'Martino', email: 'ana@example.com', phone: '0412 345 678', smsOptOut: false, activated: true }
const dad: Contact = { id: 2, firstName: 'Leo', lastName: 'Martino', email: 'leo@example.com', phone: null, smsOptOut: false, activated: false, familyAccount: 1 }
const since = '2026-12-01T00:00:00.000Z'
let n = 0
const row = (o: Partial<LogRow>): LogRow => ({ id: ++n, channel: 'email', to: 'ana@example.com', subject: 'Luca is invited to Vic Futsal Cup', status: 'sent', error: null, userId: 1, createdAt: '2026-12-02T00:00:00.000Z', providerId: null, ...o })

describe('Did the invite get through?', () => {
  it('all good: emails delivered and the text sent', () => {
    const logs = [row({}), row({ to: 'leo@example.com', userId: 2, status: 'delivered' }), row({ channel: 'sms', to: '+61412345678' })]
    expect(commsIssues({ people: [mum, dad], logs, since, waiting: true })).toEqual([])
  })

  it('a bounced email, a text that wasn’t delivered and texts turned off are problems', () => {
    expect(commsIssues({ people: [mum], logs: [row({ status: 'bounced', error: 'Bounced: Permanent' }), row({ channel: 'sms', to: '+61412345678', status: 'failed', error: 'Twilio: undelivered (30003)' })], since, waiting: false }).map((x) => x.text)).toEqual([
      'Email to ana@example.com bounced (Bounced: Permanent)',
      'Text to +61412345678 wasn’t delivered (Twilio: undelivered (30003))',
    ])
    expect(commsIssues({ people: [mum], logs: [row({}), row({ channel: 'sms', to: '+61412345678', status: 'skipped-opted-out' })], since, waiting: false })[0].text).toMatch(/replied STOP/)
  })

  it('the latest message to an address decides: a resend that worked clears the warning', () => {
    const logs = [row({ status: 'bounced', createdAt: '2026-12-02T00:00:00.000Z' }), row({ status: 'delivered', createdAt: '2026-12-03T00:00:00.000Z' }), row({ channel: 'sms', to: '+61412345678' })]
    expect(commsIssues({ people: [mum], logs, since, waiting: true })).toEqual([])
  })

  it('a corrected address the invite hasn’t gone to yet; the old address no longer counts', () => {
    const fixed = { ...mum, email: 'ana.martino@example.com' }
    const logs = [row({ status: 'bounced', userId: 99 }), row({ channel: 'sms', to: '+61412345678' })]
    expect(commsIssues({ people: [fixed], logs, since, waiting: true }).map((x) => x.text)).toEqual(['The invite hasn’t been emailed to ana.martino@example.com yet'])
    expect(commsIssues({ people: [fixed], logs, since, waiting: false })).toEqual([])
  })

  it('no mobile on file while waiting for a reply; messages before the invite don’t count', () => {
    expect(commsIssues({ people: [dad], logs: [row({ to: 'leo@example.com', userId: 2 })], since, waiting: true }).map((x) => x.text)).toEqual(['No mobile number on file, so no text was sent'])
    expect(familyLog([row({ createdAt: '2026-11-01T00:00:00.000Z' }), row({ to: 'someone@else.com', userId: 7 })], [mum], since)).toEqual([])
    expect(sentSince({ invitedAt: '2026-12-01T00:05:00.000Z', createdAt: '2026-11-30T00:00:00.000Z' })).toBe(since)
  })
})

describe('Email delivery reports', () => {
  it('maps Resend events and never goes backwards', () => {
    expect(resendStatus('email.delivered')).toBe('delivered')
    expect(resendStatus('bounced')).toBe('bounced')
    expect(resendStatus('email.clicked')).toBe('opened')
    expect(resendStatus('email.sent')).toBe(null)
    expect(nextStatus('sent', 'delivered')).toBe('delivered')
    expect(nextStatus('opened', 'delivered')).toBe(null)
    expect(nextStatus('delivered', 'bounced')).toBe('bounced')
    expect(nextStatus('not-configured', 'delivered')).toBe('delivered')
  })

  it('checks the webhook signature', () => {
    const secret = 'whsec_' + Buffer.from('test-secret-key-123').toString('base64')
    const body = '{"type":"email.bounced","data":{"email_id":"abc"}}'
    const now = 1_765_000_000_000
    const ts = String(now / 1000)
    const sig = createHmac('sha256', Buffer.from('test-secret-key-123')).update(`msg_1.${ts}.${body}`).digest('base64')
    expect(validWebhook(secret, { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body, now)).toBe(true)
    expect(validWebhook(secret, { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body + ' ', now)).toBe(false)
    expect(validWebhook(secret, { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body, now + 10 * 60_000)).toBe(false)
    expect(validWebhook(secret, { id: null, timestamp: ts, signature: `v1,${sig}` }, body, now)).toBe(false)
  })
})
