import { APIError } from 'payload'
import type { CollectionConfig } from 'payload'
import { refreshAfterChange, refreshAfterDelete } from '../../../lib/revalidate'
import { isStaff } from '../../../access'
import { TIME_RE, weekdayOptions } from '../../constants'
import { slotLabel, yearsLabel } from '../slots'

/**
 * A weekly training time within an Academy term program, for certain years of birth,
 * e.g. "Tuesday 5–6pm · Rowville Reserve · 2017s & 2018s · 24 places".
 */
export const AcademyTermSlots: CollectionConfig = {
  slug: 'academy-term-slots',
  labels: { singular: 'Term time slot', plural: 'Term time slots' },
  admin: {
    group: 'Foundation Academy',
    useAsTitle: 'title',
    defaultColumns: ['title', 'program', 'capacity', 'active'],
    description: 'Weekly training times for Academy term programs. Families are placed in a slot by their year of birth.',
  },
  access: { read: () => true, create: isStaff, update: isStaff, delete: isStaff },
  defaultSort: 'program',
  hooks: {
    afterDelete: [refreshAfterDelete],
    afterChange: [refreshAfterChange, 
      async ({ doc, previousDoc, operation, req, context }) => {
        // Changed day/time/venue or a single week → email + text paid families once
        if (operation !== 'update' || context?.skipNotify || req.data?.notifyFamilies === false) return doc
        try {
          const { notifySlotChange } = await import('../manage') // lazy: keeps the config import light
          await notifySlotChange(req.payload, previousDoc, doc)
        } catch (e) {
          req.payload.logger.error({ err: e, msg: `Telling families about the change to slot ${doc.id} failed` })
        }
        return doc
      },
    ],
    beforeValidate: [
      async ({ data, originalDoc, req }) => {
        if (!data) return data
        // Mini Ballers: ages 2–5 — fill the years of birth from the program's dates (age is checked from the DOB when booking)
        const programId = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : (v as number | undefined))
        const pid = programId(data.program ?? originalDoc?.program)
        const program = pid ? await req.payload.findByID({ collection: 'programs', id: pid, depth: 0, overrideAccess: true, req, disableErrors: true }) : null
        const toddler = program?.type === 'toddler'
        if (toddler && !((data.birthYears ?? originalDoc?.birthYears ?? []) as number[]).length) {
          const { toddlerYears } = await import('../toddler')
          data.birthYears = toddlerYears(program.startDate ?? new Date())
        }
        // Linked to one of the term's age groups: its years of birth come from the group, and the finish
        // time is whatever Management set (the group's length is worked out from its times)
        const groupKey = (data.ageGroup ?? originalDoc?.ageGroup) as string | null | undefined
        const group = groupKey ? (program?.ageGroups ?? []).find((g) => g.key === groupKey) : null
        if (groupKey && program && !group) throw new APIError(`There’s no age group “${groupKey}” in ${program.title}.`, 400, undefined, true)
        if (group) data.birthYears = (group.birthYears ?? []).map(Number)
        // Session length by age group (Management setting, e.g. U7 = 60 minutes)
        const touched = !originalDoc || 'startTime' in data || 'birthYears' in data
        if (!toddler && !group && touched && !(req.context as { skipLengthRule?: boolean })?.skipLengthRule) {
          const { lengthRules, lengthFor, addMinutes } = await import('../../session-lengths')
          const start = (data.startTime ?? originalDoc?.startTime) as string | undefined
          const year = program?.startDate ? Number(String(program.startDate).slice(0, 4)) : new Date().getFullYear()
          const mins = start ? lengthFor((data.birthYears ?? originalDoc?.birthYears) as number[], year, await lengthRules(req.payload)) : null
          if (start && mins) data.endTime = addMinutes(start, mins)
        }
        const m = { ...originalDoc, ...data }
        if (m.weekday && m.startTime && m.endTime) data.title = `${slotLabel(m)} · ${toddler ? 'Ages 2–5' : yearsLabel(m.birthYears)}`
        return data
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', admin: { readOnly: true, hidden: true } },
    {
      name: 'program',
      type: 'relationship',
      relationTo: 'programs',
      required: true,
      index: true,
      filterOptions: { type: { in: ['academy-term', 'toddler'] } },
      admin: { description: 'The Academy term program (its dates come from the linked Academy term).' },
    },
    {
      type: 'row',
      fields: [
        { name: 'weekday', type: 'select', required: true, options: weekdayOptions },
        { name: 'startTime', type: 'text', required: true, admin: { description: '24h, e.g. 17:00' }, validate: (v: unknown) => TIME_RE.test(String(v ?? '')) || 'Use 24h time, e.g. 17:00' },
        { name: 'endTime', type: 'text', required: true, admin: { description: '24h, e.g. 18:00' }, validate: (v: unknown) => TIME_RE.test(String(v ?? '')) || 'Use 24h time, e.g. 18:00' },
      ],
    },
    { type: 'row', fields: [
      { name: 'previousEndTime', label: 'Earlier finish time', type: 'text', admin: { readOnly: true, description: 'Weeks before the date on the right finished at this time (session length changed mid-term)' } },
      { name: 'previousEndUntil', label: 'until', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayOnly', displayFormat: 'd MMM yyyy' } } },
    ] },
    { name: 'venue', type: 'text' },
    {
      type: 'row',
      fields: [
        { name: 'ageGroup', label: 'Age group', type: 'text', index: true, admin: { description: 'The term’s age group (its key, e.g. u7). Years of birth then come from the group.' } },
        { name: 'birthYears', label: 'Years of birth', type: 'number', hasMany: true, required: true, admin: { description: 'e.g. 2017, 2018. Mini Ballers: leave empty — filled in for ages 2–5 (age is checked from the date of birth when booking).' } },
        { name: 'capacity', label: 'Places', type: 'number', min: 1, admin: { description: 'Leave empty for no limit' } },
      ],
    },
    { name: 'active', label: 'Taking registrations', type: 'checkbox', defaultValue: true },
    { name: 'coaches', label: 'Coaches (whole time)', type: 'relationship', relationTo: 'academy-coaches', hasMany: true, admin: { description: 'Or set coaches per group below. Easier from Management → Academy terms.' } },
    {
      name: 'notifyFamilies',
      label: 'Tell paid families about time/venue/week changes when I save',
      type: 'checkbox',
      defaultValue: true,
      virtual: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'groups',
      type: 'array',
      admin: { description: 'Optional: split the slot into groups, each with its own coaches.' },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'name', type: 'text', required: true, admin: { description: 'e.g. Group A' } },
            { name: 'coaches', type: 'relationship', relationTo: 'academy-coaches', hasMany: true },
          ],
        },
      ],
    },
    {
      name: 'exceptions',
      label: 'Week changes',
      type: 'array',
      admin: { description: 'Cancel or move a single week. Changing the slot’s day/time above changes every week.' },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'date', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayOnly', displayFormat: 'd MMM yyyy' } } },
            { name: 'cancelled', type: 'checkbox' },
            { name: 'startTime', type: 'text', admin: { description: 'New start (optional)' } },
            { name: 'endTime', type: 'text', admin: { description: 'New end (optional)' } },
          ],
        },
        { name: 'note', type: 'text', admin: { description: 'Shown to families, e.g. “Pitch closed — public holiday”' } },
      ],
    },
  ],
}
