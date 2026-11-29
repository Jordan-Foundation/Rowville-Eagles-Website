import type { CollectionConfig } from 'payload'
import { isStaff } from '../../access'

/** Coaches' and Management's notes on a trialist, each with an optional 1 / 2 / 3 rating (as on the printed sheet). */
export const TrialNotes: CollectionConfig = {
  slug: 'trial-notes',
  labels: { singular: 'Trial note', plural: 'Trial notes' },
  admin: { group: 'Selections', useAsTitle: 'note', defaultColumns: ['entry', 'rating', 'author', 'createdAt'] },
  access: { read: isStaff, create: isStaff, update: isStaff, delete: isStaff },
  defaultSort: '-createdAt',
  fields: [
    { name: 'entry', type: 'relationship', relationTo: 'selection-entries', required: true, index: true },
    { name: 'author', type: 'relationship', relationTo: 'users', required: true },
    { name: 'rating', type: 'select', options: [{ label: '1', value: '1' }, { label: '2', value: '2' }, { label: '3', value: '3' }] },
    { name: 'note', type: 'textarea', required: true, maxLength: 1000 },
  ],
}
