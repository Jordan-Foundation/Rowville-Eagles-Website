import type { CollectionConfig, GlobalConfig } from 'payload'
import { isStaff } from '../../access'
import { DEFAULT_BOOKLET_NOTE, DEFAULT_POST_TRIAL, NOT_INTERESTED_REASONS } from '../trial-groups'

const dt = { date: { pickerAppearance: 'dayAndTime' as const } }

/**
 * One intake's trial nights (e.g. "U10 Boys", Tuesday + Thursday). Holds the after-trial emails, the selection
 * deadline + decision date (worked out from the first trial, never set separately) and the outcome release.
 */
export const TrialGroups: CollectionConfig = {
  slug: 'trial-groups',
  labels: { singular: 'Trial group', plural: 'Trial groups' },
  admin: { group: 'Selections', useAsTitle: 'name', defaultColumns: ['name', 'round', 'firstTrialAt', 'selectionDueAt'], description: 'Use Management → Selections → Trial groups.' },
  access: { read: isStaff, create: isStaff, update: isStaff, delete: isStaff },
  defaultSort: '-firstTrialAt',
  hooks: {
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        // First trial, deadline and decision date always follow the nights in the group
        const ids = ((data.sessions ?? originalDoc?.sessions ?? []) as (number | { id: number })[]).map((s) => (typeof s === 'object' ? s.id : s))
        if (!ids.length) return data
        const { docs } = await req.payload.find({ collection: 'trial-sessions', where: { id: { in: ids } }, sort: 'start', limit: 50, depth: 0, overrideAccess: true, pagination: false, req })
        if (!docs.length) return data
        const settings = await req.payload.findGlobal({ slug: 'trial-settings', depth: 0, overrideAccess: true, req }).catch(() => null)
        const { selectionDates, outcomeReleaseAt } = await import('../trial-groups')
        const d = selectionDates(docs[0].start, settings?.selectionDays ?? 7)
        return { ...data, firstTrialAt: docs[0].start, selectionDueAt: d.dueAt, dueYmd: d.dueYmd, decisionYmd: d.decisionYmd, outcomes: { ...(originalDoc?.outcomes ?? {}), ...(data.outcomes ?? {}), releaseAt: outcomeReleaseAt(d.decisionYmd, settings?.outcomeTime || '09:00') } }
      },
    ],
  },
  fields: [
    { name: 'round', type: 'relationship', relationTo: 'selection-rounds', required: true, index: true },
    { name: 'name', type: 'text', required: true, admin: { description: 'e.g. U10 Boys' } },
    { name: 'sessions', label: 'Trial nights', type: 'relationship', relationTo: 'trial-sessions', hasMany: true },
    { type: 'row', fields: [
      { name: 'firstTrialAt', type: 'date', admin: { readOnly: true, ...dt } },
      { name: 'selectionDueAt', label: 'Selection due', type: 'date', admin: { readOnly: true, ...dt } },
      { name: 'dueYmd', type: 'text', admin: { hidden: true } },
      { name: 'decisionYmd', label: 'Families told on', type: 'text', admin: { readOnly: true, description: 'The day after the selection deadline' } },
    ] },
    { type: 'row', fields: [
      { name: 'attendanceCompleteAt', type: 'date', admin: { readOnly: true, ...dt } },
      { name: 'manualCompleteAt', label: 'Marked complete by hand', type: 'date', admin: { readOnly: true, ...dt } },
      { name: 'manualCompleteBy', type: 'relationship', relationTo: 'users', admin: { readOnly: true } },
    ] },
    {
      name: 'postTrial',
      label: 'After-trial emails',
      type: 'group',
      fields: [
        { type: 'row', fields: [
          { name: 'status', type: 'select', defaultValue: 'waiting', options: [{ label: 'Waiting for attendance', value: 'waiting' }, { label: 'Queued', value: 'queued' }, { label: 'Held', value: 'held' }, { label: 'Sent', value: 'sent' }] },
          { name: 'sendAt', type: 'date', admin: dt },
          { name: 'sentAt', type: 'date', admin: { readOnly: true, ...dt } },
        ] },
      ],
    },
    {
      name: 'outcomes',
      label: 'Outcome release',
      type: 'group',
      fields: [
        { type: 'row', fields: [
          { name: 'status', type: 'select', defaultValue: 'waiting', options: [{ label: 'Waiting for selection', value: 'waiting' }, { label: 'Held', value: 'held' }, { label: 'Released', value: 'released' }] },
          { name: 'releaseAt', type: 'date', admin: { readOnly: true, ...dt } },
          { name: 'releasedAt', type: 'date', admin: { readOnly: true, ...dt } },
          { name: 'releasedBy', type: 'relationship', relationTo: 'users', admin: { readOnly: true } },
        ] },
      ],
    },
    { name: 'selectionCompleteAt', type: 'date', admin: { readOnly: true, ...dt } },
    {
      name: 'meeting',
      label: 'Coaches’ selection meeting',
      type: 'group',
      fields: [
        { type: 'row', fields: [
          { name: 'at', label: 'Date and time', type: 'date', admin: dt },
          { name: 'notes', label: 'Location / notes', type: 'text' },
        ] },
      ],
    },
    { name: 'reminderRecipients', label: 'Reminders go to', type: 'relationship', relationTo: 'users', hasMany: true, filterOptions: { roles: { in: ['admin', 'committee'] } }, admin: { description: 'Leave empty for all Management' } },
    { name: 'remindersSent', type: 'text', hasMany: true, admin: { readOnly: true } },
  ],
}

/** The after-trial email sent to each player (one row per player), and the family's "still interested?" answer. */
export const TrialFollowups: CollectionConfig = {
  slug: 'trial-followups',
  labels: { singular: 'After-trial email', plural: 'After-trial emails' },
  admin: { group: 'Selections', useAsTitle: 'playerName', defaultColumns: ['playerName', 'kind', 'sentAt', 'response'] },
  access: { read: isStaff, create: () => false, update: isStaff, delete: isStaff },
  fields: [
    { type: 'row', fields: [
      { name: 'group', type: 'relationship', relationTo: 'trial-groups', required: true, index: true },
      { name: 'entry', type: 'relationship', relationTo: 'selection-entries', required: true, index: true },
      { name: 'playerName', type: 'text' },
    ] },
    { type: 'row', fields: [
      { name: 'kind', label: 'Email sent', type: 'select', required: true, options: [{ label: 'Attended', value: 'attended' }, { label: 'Did not attend', value: 'missed' }] },
      { name: 'sentAt', type: 'date', admin: dt },
      { name: 'resentAt', label: 'Corrected email sent', type: 'date', admin: dt },
    ] },
    { type: 'row', fields: [
      { name: 'response', label: 'Still interested?', type: 'select', options: [{ label: 'Yes', value: 'yes' }, { label: 'No longer interested', value: 'no' }, { label: 'No response', value: 'none' }] },
      { name: 'respondedAt', type: 'date', admin: dt },
      { name: 'reminderAt', label: 'Reminder sent', type: 'date', admin: dt },
    ] },
    { type: 'row', fields: [
      { name: 'reason', type: 'select', options: NOT_INTERESTED_REASONS.map((r) => ({ label: r, value: r })) },
      { name: 'reasonText', type: 'text' },
    ] },
    { name: 'bookedSession', label: 'Booked another trial', type: 'relationship', relationTo: 'trial-sessions' },
  ],
}

/** Trial settings: deadline rule, send times, reminders and the after-trial email templates. */
export const TrialSettings: GlobalConfig = {
  slug: 'trial-settings',
  label: 'Trial settings',
  admin: { group: 'Selections', description: 'Use Management → Selections → Trial settings.' },
  access: { read: isStaff, update: isStaff },
  fields: [
    { type: 'row', fields: [
      { name: 'selectionDays', label: 'Selection due within __ days of the first trial', type: 'number', defaultValue: 7, min: 1, max: 28 },
      { name: 'emailHour', label: 'After-trial emails go at (hour, 24h)', type: 'number', defaultValue: 19, min: 0, max: 23 },
      { name: 'emailDelayHours', label: '…or this many hours after attendance is complete, if later', type: 'number', defaultValue: 2, min: 0, max: 24 },
      { name: 'outcomeTime', label: 'Outcomes go on the decision date at', type: 'text', defaultValue: '09:00' },
    ] },
    { type: 'row', fields: [
      { name: 'reminderTime', label: 'Reminder time', type: 'text', defaultValue: '09:00' },
      { name: 'xAfternoonTime', label: 'Decision-day second alert', type: 'text', defaultValue: '15:00' },
      {
        name: 'remindersOff',
        label: 'Reminders switched off',
        type: 'select',
        hasMany: true,
        options: [
          { label: 'Trials are done', value: 'done' },
          { label: 'Set the coaches’ meeting', value: 'meeting-set' },
          { label: 'Meeting tomorrow', value: 'meeting-eve' },
          { label: 'Due in 2 days', value: 'due-2' },
          { label: 'Due tonight', value: 'due-0' },
          { label: 'Overdue (daily)', value: 'overdue' },
          { label: 'Decision day — outcomes not sent', value: 'x-day' },
        ],
      },
    ] },
    { name: 'coachesSeeContacts', label: 'Coaches can see parent contact details in selection', type: 'checkbox', defaultValue: false },
    { type: 'row', fields: [
      { name: 'booklet', label: 'Program booklet (attached to Successful outcome emails)', type: 'upload', relationTo: 'documents' },
      { name: 'bookletNote', label: 'Booklet sentence in the Successful email', type: 'textarea', defaultValue: DEFAULT_BOOKLET_NOTE, admin: { rows: 3 } },
    ] },
    {
      name: 'templates',
      label: 'After-trial emails',
      type: 'group',
      admin: { description: 'Merge fields: {{parent_first_name}} {{player_names}} {{group_name}} {{decision_date}} {{club_phone}}. In the “did not attend” email, {{buttons}} is where the Yes / No buttons go. **text** is bold.' },
      fields: [
        { name: 'attendedSubject', label: 'Attended — subject', type: 'text', defaultValue: DEFAULT_POST_TRIAL.attendedSubject },
        { name: 'attendedBody', label: 'Attended — message', type: 'textarea', defaultValue: DEFAULT_POST_TRIAL.attendedBody, admin: { rows: 12 } },
        { name: 'missedSubject', label: 'Did not attend — subject', type: 'text', defaultValue: DEFAULT_POST_TRIAL.missedSubject },
        { name: 'missedBody', label: 'Did not attend — message', type: 'textarea', defaultValue: DEFAULT_POST_TRIAL.missedBody, admin: { rows: 10 } },
        { name: 'missedReminderSubject', label: 'Reminder — subject', type: 'text', defaultValue: DEFAULT_POST_TRIAL.missedReminderSubject },
        { name: 'missedReminderFirstLine', label: 'Reminder — first line', type: 'text', defaultValue: DEFAULT_POST_TRIAL.missedReminderFirstLine },
      ],
    },
  ],
}
