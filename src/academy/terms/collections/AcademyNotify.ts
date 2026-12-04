import type { CollectionConfig } from 'payload'
import { isStaff } from '../../../access'

/** "Notify me" sign-ups from the Academy booking page while bookings are closed. Emailed once when bookings open. */
export const AcademyNotify: CollectionConfig = {
  slug: 'academy-notify',
  labels: { singular: 'Notify me sign-up', plural: 'Academy notify me' },
  admin: { group: 'Academy', useAsTitle: 'email', defaultColumns: ['email', 'program', 'createdAt', 'notifiedAt'] },
  access: { read: isStaff, create: () => false, update: isStaff, delete: isStaff },
  defaultSort: '-createdAt',
  fields: [
    { name: 'email', type: 'email', required: true, index: true },
    { name: 'program', label: 'Term', type: 'relationship', relationTo: 'programs', index: true },
    { name: 'notifiedAt', label: 'Bookings-open email sent', type: 'date', admin: { readOnly: true } },
  ],
}
