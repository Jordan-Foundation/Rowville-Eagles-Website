import type { CollectionConfig } from 'payload'
import { isStaff } from '../access'

/** RFA tournaments: Management invites RFA players into squads; families accept or decline (and pay any fee). */
export const RfaTournaments: CollectionConfig = {
  slug: 'rfa-tournaments',
  labels: { singular: 'RFA tournament', plural: 'RFA tournaments' },
  admin: { group: 'Foundation Academy', useAsTitle: 'name', defaultColumns: ['name', 'startDate', 'venue', 'rsvpDeadline'] },
  access: { read: isStaff, create: isStaff, update: isStaff, delete: isStaff },
  defaultSort: '-startDate',
  fields: [
    { name: 'name', type: 'text', required: true },
    { type: 'row', fields: [
      { name: 'startDate', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayOnly', displayFormat: 'd MMM yyyy' } } },
      { name: 'endDate', type: 'date', admin: { date: { pickerAppearance: 'dayOnly', displayFormat: 'd MMM yyyy' } } },
    ] },
    { type: 'row', fields: [
      { name: 'venue', type: 'text' },
      { name: 'ageGroups', label: 'Age group(s)', type: 'text', admin: { placeholder: 'U10, U11' } },
    ] },
    { type: 'row', fields: [
      { name: 'squadSize', label: 'Squad size limit', type: 'number', required: true, defaultValue: 10, min: 1, max: 40 },
      { name: 'fee', label: 'Fee per player (AUD, optional)', type: 'number', min: 0 },
      { name: 'rsvpDeadline', label: 'RSVP by', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    ] },
    { name: 'arrivalTime', label: 'Arrival time', type: 'text', admin: { placeholder: 'Arrive 8:15am for a 9am first game' } },
    { name: 'whatToBring', label: 'What to bring', type: 'textarea' },
    { name: 'details', type: 'textarea' },
  ],
}

export const TournamentSquads: CollectionConfig = {
  slug: 'tournament-squads',
  labels: { singular: 'Tournament squad', plural: 'Tournament squads' },
  admin: { group: 'Foundation Academy', useAsTitle: 'name', defaultColumns: ['name', 'tournament', 'limit'] },
  access: { read: isStaff, create: isStaff, update: isStaff, delete: isStaff },
  fields: [
    { name: 'tournament', type: 'relationship', relationTo: 'rfa-tournaments', required: true, index: true },
    { name: 'name', type: 'text', required: true, admin: { placeholder: 'U11 Squad A' } },
    { name: 'birthYears', label: 'Years of birth', type: 'number', hasMany: true, admin: { description: 'Used to suggest players' } },
    { name: 'limit', label: 'Squad size (blank = the tournament’s)', type: 'number', min: 1, max: 40 },
    { name: 'coaches', type: 'relationship', relationTo: 'users', hasMany: true, admin: { description: 'Coaches/managers of the squad’s team page (notices, fixtures, Team Chat)' } },
    { name: 'team', label: 'Team page', type: 'relationship', relationTo: 'teams', admin: { readOnly: true, description: 'Created automatically; confirmed players are added to it' } },
    { type: 'row', fields: [
      { name: 'joinOpen', label: 'Join link on', type: 'checkbox', defaultValue: false, admin: { description: 'Families with the link can add their player (until the squad is full or the RSVP deadline)' } },
      { name: 'joinToken', type: 'text', unique: true, index: true, admin: { hidden: true } },
    ] },
    {
      name: 'priceLinks', label: 'Special price links (one player each)', type: 'array',
      admin: { readOnly: true, description: 'A personal link for one player at a special price (e.g. some days only). The family opens it, adds their details (no account needed) and pays. Works once. Managed on the team’s Invite tab.' },
      fields: [
        { name: 'token', type: 'text', required: true, index: true, admin: { hidden: true } },
        { type: 'row', fields: [
          { name: 'firstName', label: 'Player first name', type: 'text', required: true },
          { name: 'lastName', label: 'Player last name', type: 'text', required: true },
        ] },
        { type: 'row', fields: [
          { name: 'price', label: 'Price (AUD)', type: 'number', required: true, min: 0 },
          { name: 'priceNote', label: 'What it covers', type: 'text' },
          { name: 'open', label: 'Link on', type: 'checkbox', defaultValue: true },
        ] },
        { type: 'row', fields: [
          { name: 'email', label: 'Sent to (email)', type: 'text' },
          { name: 'mobile', label: 'Sent to (mobile)', type: 'text' },
          { name: 'sentAt', type: 'date' },
        ] },
      ],
    },
    { type: 'row', fields: [
      { name: 'firstGamesSentAt', label: 'First games sent', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } },
      { name: 'firstGamesSent', label: 'First games sent to', type: 'text', admin: { readOnly: true } },
    ] },
    { name: 'removedAt', label: 'Deleted', type: 'date', admin: { readOnly: true, description: 'Deleted by Management (kept only for its old declined / withdrawn invites)' } },
  ],
}

export const INVITE_STATUSES = ['invited', 'accepted', 'declined', 'expired', 'paid', 'withdrawn'] as const

export const TournamentInvites: CollectionConfig = {
  slug: 'tournament-invites',
  labels: { singular: 'Tournament invite', plural: 'Tournament invites' },
  admin: { group: 'Foundation Academy', useAsTitle: 'playerName', defaultColumns: ['playerName', 'squad', 'status', 'invitedAt'] },
  access: { read: isStaff, create: isStaff, update: isStaff, delete: isStaff },
  indexes: [{ fields: ['squad', 'participant'], unique: true }],
  hooks: {
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        if (doc.status === previousDoc?.status) return doc
        if (doc.status === 'paid' || previousDoc?.status === 'paid') {
          const { syncInviteTeam } = await import('./service')
          await syncInviteTeam(req.payload, doc).catch((e) => req.payload.logger.error({ err: e, msg: `Tournament team page for invite ${doc.id} failed` }))
        }
        return doc
      },
    ],
  },
  fields: [
    { name: 'tournament', type: 'relationship', relationTo: 'rfa-tournaments', required: true, index: true },
    { name: 'squad', type: 'relationship', relationTo: 'tournament-squads', required: true, index: true },
    { name: 'participant', label: 'Player', type: 'relationship', relationTo: 'participants', required: true, index: true },
    { name: 'account', label: 'Family', type: 'relationship', relationTo: 'users', index: true },
    { type: 'row', fields: [
      { name: 'playerName', type: 'text' },
      { name: 'birthYear', type: 'number' },
    ] },
    { name: 'status', type: 'select', required: true, defaultValue: 'invited', index: true, options: [
      { label: 'Invited', value: 'invited' }, { label: 'Accepted (fee to pay)', value: 'accepted' }, { label: 'Declined', value: 'declined' },
      { label: 'Expired (no reply by the deadline)', value: 'expired' }, { label: 'Confirmed / paid', value: 'paid' }, { label: 'Withdrawn by Management', value: 'withdrawn' },
    ] },
    { name: 'token', type: 'text', required: true, unique: true, index: true, admin: { hidden: true } },
    { type: 'row', fields: [
      { name: 'invitedAt', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } },
      { name: 'respondedAt', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } },
      { name: 'reminderAt', label: 'Reminder sent', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } },
      { name: 'paidAt', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } },
    ] },
    { name: 'invoice', type: 'relationship', relationTo: 'invoices', admin: { readOnly: true } },
    { name: 'feeNote', label: 'Fee note', type: 'text', admin: { readOnly: true, description: 'e.g. no extra charge because the player is already confirmed in another team' } },
    { type: 'row', fields: [
      { name: 'price', label: 'Special price (AUD)', type: 'number', min: 0, admin: { readOnly: true, description: 'Blank = the tournament fee. E.g. for a player coming to only some days. Change it on the team’s Players tab.' } },
      { name: 'priceNote', label: 'What the special price covers', type: 'text', admin: { readOnly: true, description: 'Shown to the family, e.g. “Saturday games only”' } },
    ] },
    { name: 'joinLink', label: 'Joined from special price link', type: 'text', index: true, admin: { readOnly: true, hidden: true } },
    { name: 'invitedBy', type: 'relationship', relationTo: 'users', admin: { readOnly: true } },
  ],
}
