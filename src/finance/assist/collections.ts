import type { Access, CollectionConfig, Field, FieldAccess, GlobalConfig } from 'payload'
import { isAdmin } from '../../access'

/**
 * Financial assistance for Rowville Eagles registration: payment plans (admins, Finance) and scholarships
 * (directors only — users with "Can see scholarships" ticked).
 */

type WithFlag = { canSeeScholarships?: boolean | null } | null | undefined
export const isDirectorUser = (u: unknown) => Boolean((u as WithFlag)?.canSeeScholarships)
export const isDirector: Access = ({ req: { user } }) => isDirectorUser(user)
export const directorField: FieldAccess = ({ req: { user } }) => isDirectorUser(user)

const dt = { date: { pickerAppearance: 'dayAndTime' as const } }

export const PaymentPlans: CollectionConfig = {
  slug: 'payment-plans',
  labels: { singular: 'Payment plan', plural: 'Payment plans' },
  admin: { group: 'Finance', useAsTitle: 'playerName', defaultColumns: ['playerName', 'total', 'frequency', 'status'], description: 'Use Management → Finance → Payment plans.' },
  access: { read: isAdmin, create: () => false, update: isAdmin, delete: () => false },
  fields: [
    { type: 'row', fields: [
      { name: 'entry', type: 'relationship', relationTo: 'selection-entries', required: true, index: true },
      { name: 'booking', label: 'First payment', type: 'relationship', relationTo: 'bookings', index: true },
      { name: 'account', type: 'relationship', relationTo: 'users', index: true },
    ] },
    { type: 'row', fields: [
      { name: 'playerName', type: 'text' },
      { name: 'contactEmail', type: 'text' },
      { name: 'program', type: 'text' },
    ] },
    { type: 'row', fields: [
      { name: 'total', type: 'number', required: true },
      { name: 'frequency', type: 'select', required: true, options: [{ label: 'Monthly', value: 'monthly' }, { label: 'Fortnightly', value: 'fortnightly' }] },
      { name: 'status', type: 'select', required: true, defaultValue: 'active', index: true, options: [{ label: 'On track', value: 'active' }, { label: 'Overdue', value: 'overdue' }, { label: 'Completed', value: 'completed' }, { label: 'Paused', value: 'paused' }, { label: 'Cancelled', value: 'cancelled' }] },
    ] },
    {
      name: 'instalments',
      type: 'array',
      fields: [
        { type: 'row', fields: [
          { name: 'n', type: 'number', required: true },
          { name: 'dueAt', type: 'date', required: true, admin: dt },
          { name: 'amount', type: 'number', required: true },
          { name: 'status', type: 'select', required: true, defaultValue: 'scheduled', options: ['scheduled', 'paid', 'failed', 'overdue', 'cancelled'] },
        ] },
        { type: 'row', fields: [
          { name: 'attempts', type: 'number', defaultValue: 0 },
          { name: 'nextAttemptAt', type: 'date', admin: dt },
          { name: 'paidAt', type: 'date', admin: dt },
          { name: 'paidVia', type: 'select', options: [{ label: 'Card (automatic)', value: 'card' }, { label: 'Paid off early', value: 'payoff' }, { label: 'Marked paid by Management', value: 'manual' }, { label: 'First payment at checkout', value: 'checkout' }] },
        ] },
        { type: 'row', fields: [
          { name: 'paymentIntentId', type: 'text' },
          { name: 'lastError', type: 'text' },
        ] },
      ],
    },
    { type: 'row', fields: [
      { name: 'failedEmailAt', type: 'date', admin: { readOnly: true, ...dt } },
      { name: 'overdueNotifiedAt', type: 'date', admin: { readOnly: true, ...dt } },
      { name: 'completedAt', type: 'date', admin: { readOnly: true, ...dt } },
    ] },
    { name: 'stripeCustomerId', type: 'text', admin: { readOnly: true } },
    { name: 'stripePaymentMethodId', type: 'text', admin: { readOnly: true } },
    { name: 'token', type: 'text', index: true, admin: { hidden: true }, access: { read: () => false } },
    { name: 'testFailNext', type: 'number', admin: { hidden: true, description: 'Test mode only: fail the next N charges' } },
    { name: 'testFailCode', type: 'text', admin: { hidden: true } },
  ],
}

const directorOnly = { read: isDirector, create: isDirector, update: isDirector, delete: () => false }

export const ScholarshipApplications: CollectionConfig = {
  slug: 'scholarship-applications',
  labels: { singular: 'Scholarship application', plural: 'Scholarship applications' },
  admin: { group: 'Finance', useAsTitle: 'reference', defaultColumns: ['reference', 'status', 'createdAt'], hidden: ({ user }) => !isDirectorUser(user), description: 'Directors only. Use Management → Finance → Scholarships.' },
  access: directorOnly,
  fields: [
    { type: 'row', fields: [
      { name: 'reference', type: 'text', index: true },
      { name: 'entry', type: 'relationship', relationTo: 'selection-entries', required: true, index: true },
      { name: 'account', type: 'relationship', relationTo: 'users' },
    ] },
    { type: 'row', fields: [
      { name: 'parentName', type: 'text' },
      { name: 'email', type: 'text' },
      { name: 'mobile', type: 'text' },
    ] },
    { name: 'players', type: 'text' },
    { name: 'supportLevel', type: 'select', required: true, options: [{ label: 'Full registration', value: 'full' }, { label: 'Part of the registration', value: 'part' }, { label: 'Not sure', value: 'unsure' }] },
    { name: 'situation', type: 'textarea' },
    { name: 'wantsPlan', label: 'Would a payment plan for any remaining amount help?', type: 'select', options: [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }] },
    { name: 'other', label: 'Anything else', type: 'textarea' },
    { type: 'row', fields: [
      { name: 'fee', label: 'Registration fee', type: 'number' },
      { name: 'status', type: 'select', required: true, defaultValue: 'new', index: true, options: [{ label: 'New', value: 'new' }, { label: 'Approved — full', value: 'approved_full' }, { label: 'Approved — part', value: 'approved_partial' }, { label: 'Declined', value: 'declined' }] },
      { name: 'amountApproved', type: 'number' },
    ] },
    { name: 'privateNotes', type: 'textarea' },
    { type: 'row', fields: [
      { name: 'decidedBy', type: 'relationship', relationTo: 'users' },
      { name: 'decidedAt', type: 'date', admin: dt },
    ] },
  ],
}

export const ScholarshipCredits: CollectionConfig = {
  slug: 'scholarship-credits',
  labels: { singular: 'Scholarship credit', plural: 'Scholarship credits' },
  admin: { group: 'Finance', useAsTitle: 'amount', hidden: ({ user }) => !isDirectorUser(user) },
  access: directorOnly,
  fields: [
    { type: 'row', fields: [
      { name: 'entry', type: 'relationship', relationTo: 'selection-entries', required: true, index: true },
      { name: 'application', type: 'relationship', relationTo: 'scholarship-applications' },
      { name: 'booking', type: 'relationship', relationTo: 'bookings' },
    ] },
    { type: 'row', fields: [
      { name: 'amount', type: 'number', required: true },
      { name: 'season', type: 'number', index: true },
      { name: 'createdBy', type: 'relationship', relationTo: 'users' },
    ] },
  ],
}

/** Settings for plans and scholarships (part of Finance settings). */
export const assistanceSettingsFields: Field = {
  name: 'assistance',
  label: 'Financial assistance (Rowville Eagles registration)',
  type: 'group',
  fields: [
    { type: 'row', fields: [
      { name: 'planMonths', label: 'Payment plan length (months)', type: 'number', defaultValue: 3, min: 1, max: 12 },
      { name: 'monthlyCount', label: 'Monthly: number of payments', type: 'number', defaultValue: 3, min: 2, max: 12 },
      { name: 'fortnightlyCount', label: 'Fortnightly: number of payments', type: 'number', defaultValue: 6, min: 2, max: 26 },
    ] },
    { name: 'reviewTimeframe', label: 'Scholarship replies: “we’ll be in touch …”', type: 'text', defaultValue: 'within a few days' },
  ],
}

export const DEFAULT_DECISION_EMAILS = {
  fullSubject: 'Good news about {player}’s registration',
  fullBody:
    'Hi {parent},\n\nThank you for reaching out. We’re pleased to let you know the club will cover {player}’s registration in full — there’s nothing to pay.\n\n{player} is all set for the season. We’ll be in touch soon with shirt numbers, team details and your coach.\n\nThis stays between you and the club’s directors. If you have any questions, just reply to this email.',
  partialSubject: 'About {player}’s registration',
  partialBody:
    'Hi {parent},\n\nThank you for reaching out. The club will cover {covered} of {player}’s registration, leaving {remaining} to pay.\n\nYou can pay the rest in one go, or spread it into smaller automatic payments with a payment plan — both are on the registration page.\n\nThis stays between you and the club’s directors. If you have any questions, just reply to this email.',
  declinedSubject: 'About {player}’s registration',
  declinedBody:
    'Hi {parent},\n\nThank you for reaching out, and for telling us a little about your situation. We’re not able to offer a scholarship this time, and we’re sorry we can’t do more.\n\nIf it would help, you can spread the registration into smaller automatic payments with a payment plan — the option is on the registration page.\n\nThis stays between you and the club’s directors. If you have any questions, just reply to this email.',
}

/** Directors only: the fund figure and the decision emails ({parent} {player} {covered} {remaining}). */
export const ScholarshipSettings: GlobalConfig = {
  slug: 'scholarship-settings',
  label: 'Scholarship settings',
  admin: { group: 'Finance', hidden: ({ user }) => !isDirectorUser(user), description: 'Directors only. Use Management → Finance → Scholarships.' },
  access: { read: isDirector, update: isDirector },
  fields: [
    { name: 'fund', label: 'Scholarship fund set aside this season (AUD, optional)', type: 'number', min: 0 },
    { name: 'fullSubject', type: 'text', defaultValue: DEFAULT_DECISION_EMAILS.fullSubject },
    { name: 'fullBody', type: 'textarea', defaultValue: DEFAULT_DECISION_EMAILS.fullBody },
    { name: 'partialSubject', type: 'text', defaultValue: DEFAULT_DECISION_EMAILS.partialSubject },
    { name: 'partialBody', type: 'textarea', defaultValue: DEFAULT_DECISION_EMAILS.partialBody },
    { name: 'declinedSubject', type: 'text', defaultValue: DEFAULT_DECISION_EMAILS.declinedSubject },
    { name: 'declinedBody', type: 'textarea', defaultValue: DEFAULT_DECISION_EMAILS.declinedBody },
  ],
}
