import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'
import { isStaff } from '../access'

/** PDFs for families (e.g. the program booklet attached to Successful outcome emails). Anyone with the link can open them. */
export const Documents: CollectionConfig = {
  slug: 'documents',
  labels: { singular: 'Document (PDF)', plural: 'Documents (PDF)' },
  admin: {
    group: 'Club',
    useAsTitle: 'title',
    description: 'PDFs for families, such as the program booklet. Choose which one goes with Successful outcome emails in Management → Selections → Trial settings.',
  },
  access: { read: () => true, create: isStaff, update: isStaff, delete: isStaff },
  hooks: {
    beforeOperation: [
      ({ operation }) => {
        // On Vercel the server disk is read-only: uploads only work once Vercel Blob storage is connected.
        if ((operation === 'create' || operation === 'update') && process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) {
          throw new APIError('File storage isn’t connected. In Vercel: Storage → Create → Blob → connect it to this project, then redeploy.', 500, undefined, true)
        }
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true, admin: { description: 'e.g. "Rowville Eagles 2027 program booklet"' } },
    // Vercel Blob storage key — declared here (as on Media) so the database is the same with or without a Blob token.
    { name: '_objectKey', type: 'text', admin: { hidden: true, readOnly: true, disableBulkEdit: true, disableListColumn: true, disableListFilter: true, disableGroupBy: true } },
  ],
  upload: { mimeTypes: ['application/pdf'] },
}
