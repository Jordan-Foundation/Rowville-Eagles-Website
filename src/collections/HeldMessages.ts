import type { CollectionConfig } from 'payload'
import { isStaff } from '../access'

/** Automatic emails / texts / phone notifications that came up overnight (e.g. a Stripe renewal at 3am), waiting for 9am. */
export const HeldMessages: CollectionConfig = {
  slug: 'held-messages',
  labels: { singular: 'Message waiting for 9am', plural: 'Messages waiting for 9am' },
  admin: { group: 'People', useAsTitle: 'summary', defaultColumns: ['channel', 'summary', 'sendAfter', 'source'] },
  access: { read: isStaff, create: () => false, update: () => false, delete: () => false },
  defaultSort: 'sendAfter',
  fields: [
    { name: 'channel', type: 'select', required: true, options: ['email', 'sms', 'push'] },
    { name: 'summary', type: 'text', required: true },
    { name: 'sendAfter', label: 'Sends at', type: 'date', required: true, index: true, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'source', type: 'text' },
    { name: 'data', type: 'json', required: true, admin: { readOnly: true } },
  ],
}
