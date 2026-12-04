import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'
import { CAMP_DEFAULTS, campDayList } from '../lib/camps'
import { localToUtc, localYmd } from '../lib/time'
import { refreshAfterChange, refreshAfterDelete } from '../lib/revalidate'
import { isStaff, publishedOrStaff } from '../access'

/**
 * Anything a family can book and pay for. One model, one checkout, one calendar:
 * season registrations, holiday camps, tournaments, Academy terms & trials, 1-on-1 sessions.
 */
export const programTypes = [
  { label: 'Season registration', value: 'registration' },
  { label: 'Holiday camp', value: 'holiday-camp' },
  { label: 'Tournament', value: 'tournament' },
  { label: 'Academy term', value: 'academy-term' },
  { label: 'Academy full year', value: 'academy-year' },
  { label: 'Mini Ballers (ages 2–5)', value: 'toddler' },
  { label: 'Community night', value: 'community' },
  { label: 'Academy trial session', value: 'academy-trial' },
  { label: '1-on-1 session', value: 'private-session' },
] as const

/** Which Stripe account is paid. Team registrations → Club; everything else → Academy (override per program). */
export const defaultPayee = (type?: string | null): 'club' | 'academy' => (type === 'registration' || type === 'toddler' || type === 'community' ? 'club' : 'academy')

/** Rowville Eagles (club) programs vs Foundation Academy programs. Mini Ballers and Community night are club programs. */
export const defaultBrand = (type?: string | null): 'club' | 'academy' => (type === 'registration' || type === 'toddler' || type === 'community' ? 'club' : 'academy')

export const Programs: CollectionConfig = {
  slug: 'programs',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'type', 'brand', 'startDate', 'status'],
    group: 'Programs & Bookings',
  },
  access: {
    read: publishedOrStaff('status', ['open', 'full', 'closed']),
    create: isStaff,
    update: isStaff,
    delete: isStaff,
  },
  defaultSort: 'startDate',
  hooks: {
    afterChange: [
      refreshAfterChange,
      // An age group's years of birth changed: its training times follow (no family emails — times are unchanged)
      async ({ doc, previousDoc, operation, req }) => {
        if (operation !== 'update' || doc.type !== 'academy-term') return doc
        const before = new Map(((previousDoc?.ageGroups ?? []) as { key?: string | null; birthYears?: number[] | null }[]).map((g) => [g.key, (g.birthYears ?? []).join(',')]))
        const changed = ((doc.ageGroups ?? []) as { key?: string | null; birthYears?: number[] | null }[]).filter((g) => g.key && before.has(g.key) && before.get(g.key) !== (g.birthYears ?? []).join(','))
        for (const g of changed) {
          const { docs } = await req.payload.find({ collection: 'academy-term-slots', where: { program: { equals: doc.id }, ageGroup: { equals: g.key } }, limit: 100, depth: 0, pagination: false, overrideAccess: true, req })
          for (const s of docs) await req.payload.update({ collection: 'academy-term-slots', id: s.id, data: { birthYears: g.birthYears ?? [] }, overrideAccess: true, req, context: { skipNotify: true, skipLengthRule: true } })
        }
        return doc
      },
      // An Academy term opening for registrations gets its "registrations are open" announcement
      async ({ doc, previousDoc, operation, req }) => {
        if (operation !== 'update' || doc.type !== 'academy-term' || doc.status !== 'open' || previousDoc?.status === 'open') return doc
        try {
          await (await import('../academy/announcements')).announceOpening(req.payload, doc.id)
        } catch (e) {
          req.payload.logger.error({ err: e, msg: 'Could not create the registrations announcement' })
        }
        return doc
      },
    ],
    afterDelete: [refreshAfterDelete],
    beforeValidate: [
      async ({ data, req, originalDoc }) => {
        if (!data) return data
        // Academy group programs follow their shared term's dates
        // Partial updates (e.g. from the Prices page) only carry the changed fields
        const type = data.type ?? originalDoc?.type
        const termId = typeof data.academyTerm === 'object' ? data.academyTerm?.id : data.academyTerm
        const termProgram = type === 'academy-term' || type === 'toddler'
        if (termProgram && termId) {
          const term = await req.payload.findByID({ collection: 'academy-terms', id: termId, depth: 0, req, disableErrors: true })
          if (term && term.category === 'school-holidays') throw new APIError(`${term.name} is a school holidays timeframe — Academy programs run in school terms only.`, 400, undefined, true)
          if (term) {
            data.startDate = term.startDate
            data.endDate = term.endDate
          }
        }
        // Per-term Academy pricing (Terms 1 and 4): $400 by default
        if (type === 'academy-term' && (data.pricingMode ?? originalDoc?.pricingMode) === 'per-term' && data.termPrice == null && originalDoc?.termPrice == null) data.termPrice = 400
        if (type === 'academy-year' && data.discountPct == null && originalDoc?.discountPct == null) data.discountPct = 10
        // Full year: dates from its first and last term; the card price is an estimate (worked out exactly at booking)
        if (type === 'academy-year') {
          const merged = { ...originalDoc, ...data }
          const ids = ((merged.yearPrograms ?? []) as unknown[]).map((v) => (v && typeof v === 'object' ? (v as { id: number }).id : (v as number))).filter(Boolean)
          if (ids.length) {
            const { docs: terms } = await req.payload.find({ pagination: false, collection: 'programs', where: { id: { in: ids } }, limit: 4, depth: 0, req, overrideAccess: true })
            const starts = terms.map((t) => t.startDate).filter(Boolean).sort() as string[]
            const ends = terms.map((t) => t.endDate).filter(Boolean).sort() as string[]
            if (starts.length) data.startDate = starts[0]
            if (ends.length) data.endDate = ends.at(-1)
            try {
              const { loadYear, yearEstimate } = await import('../academy/terms/full-year')
              const est = yearEstimate(await loadYear(req.payload, { ...merged, yearPrograms: ids } as never))
              if (est) data.price = est.total
            } catch { /* estimate only */ }
          }
        }
        // Age groups: a stable key each (links training times), years of birth in one group only; no-session dates at local midnight
        if (type === 'academy-term' && Array.isArray(data.ageGroups)) {
          const { keyFromLabel, ageGroupWarnings } = await import('../academy/terms/age-groups')
          const used = new Set<string>()
          for (const g of data.ageGroups as { key?: string | null; label?: string | null; birthYears?: number[] | null }[]) {
            let key = g.key || keyFromLabel(g.label ?? '')
            for (let n = 2; used.has(key); n++) key = `${g.key || keyFromLabel(g.label ?? '')}-${n}`
            used.add(key)
            g.key = key
          }
          const clash = ageGroupWarnings((data.ageGroups as { label: string; birthYears: number[] }[]).map((g) => ({ label: g.label, birthYears: (g.birthYears ?? []).map(Number) }))).find((w) => w.includes(' in both '))
          if (clash) throw new APIError(clash, 400, undefined, true)
        }
        if (type === 'academy-term' && Array.isArray(data.noSessionDates)) {
          for (const n of data.noSessionDates as { date?: string | null }[]) if (n?.date) n.date = localToUtc(localYmd(new Date(n.date)), '00:00').toISOString()
        }
        // Academy group terms are priced per session (default $25)
        if (type === 'academy-term' && data.pricePerSession == null && !originalDoc?.id) data.pricePerSession = 25
        if (type === 'academy-term' && data.twoNightPricePerSession === undefined && !originalDoc?.id) data.twoNightPricePerSession = 20
        // Mini Ballers: $20 a session, one night a week
        if (type === 'toddler' && data.pricePerSession == null && !originalDoc?.id) data.pricePerSession = 20
        if (type === 'toddler') data.twoNightPricePerSession = null
        // Holiday camps: full camp $300 or $110 a day by default; the flat price follows the full-camp price.
        // Camp days default to every weekday between the start and end dates.
        if (type === 'holiday-camp') {
          const merged = { ...originalDoc, ...data }
          if (merged.fullCampPrice == null) data.fullCampPrice = merged.price || CAMP_DEFAULTS.fullPrice
          if (merged.dayPrice == null) data.dayPrice = CAMP_DEFAULTS.dayPrice
          data.price = data.fullCampPrice ?? merged.fullCampPrice
          if (Array.isArray(data.campDays)) {
            for (const d of data.campDays) {
              if (d?.date) d.date = localToUtc(localYmd(new Date(d.date)), '00:00').toISOString()
              for (const k of ['startTime', 'endTime'] as const) if (d?.[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d[k])) throw new APIError(`Camp day times must be 24-hour HH:MM, e.g. 09:00 (got "${d[k]}").`, 400, undefined, true)
            }
          }
          const days = data.campDays ?? originalDoc?.campDays ?? []
          if (!days.length && merged.startDate) {
            data.campDays = campDayList({ startDate: merged.startDate, endDate: merged.endDate }).map((d) => ({ date: localToUtc(d.date, '00:00').toISOString(), startTime: d.start, endTime: d.end }))
          }
          const tf = typeof merged.timeframe === 'object' ? merged.timeframe?.id : merged.timeframe
          if (tf) {
            const t = await req.payload.findByID({ collection: 'academy-terms', id: tf, depth: 0, req, disableErrors: true })
            if (t && t.category !== 'school-holidays') throw new APIError(`${t.name} is a school term — camps go in a school holidays timeframe.`, 400, undefined, true)
          }
        }
        // The flat price isn't used for per-session terms; keep the column filled
        if (data.price == null || (data.price as unknown) === '') data.price = originalDoc?.price ?? 0
        return {
          ...data,
          ...(!originalDoc?.id && !data.brand ? { brand: defaultBrand(type) } : {}),
          payee: data.payee || originalDoc?.payee || defaultPayee(type),
          visibility: data.visibility || originalDoc?.visibility || (type === 'registration' ? 'offer-only' : 'public'),
        }
      },
    ],
  },
  fields: [
    {
      name: 'payee',
      label: 'Payments go to',
      type: 'select',
      options: [
        { label: 'Rowville Eagles FC (club Stripe account)', value: 'club' },
        { label: 'Rowville Foundation Academy (academy Stripe account)', value: 'academy' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Auto-set from program type: team registrations → Club; camps, tournaments, Academy, 1-on-1s → Academy.',
      },
    },
    { name: 'title', type: 'text', required: true },
    { name: 'slug', type: 'text', required: true, unique: true, index: true },
    {
      type: 'row',
      fields: [
        { name: 'type', index: true, type: 'select', required: true, options: [...programTypes] },
        {
          name: 'brand',
          type: 'select',
          required: true,
          defaultValue: 'club',
          options: [
            { label: 'Rowville Eagles', value: 'club' },
            { label: 'Rowville Foundation Academy', value: 'academy' },
          ],
        },
        {
          name: 'status', index: true,
          type: 'select',
          required: true,
          defaultValue: 'draft',
          options: [
            { label: 'Draft (hidden)', value: 'draft' },
            { label: 'Open for bookings', value: 'open' },
            { label: 'Full / waitlist', value: 'full' },
            { label: 'Closed', value: 'closed' },
          ],
        },
      ],
    },
    {
      name: 'visibility',
      type: 'select',
      options: [
        { label: 'Public — anyone can book', value: 'public' },
        { label: 'By offer only — after trials (team registrations)', value: 'offer-only' },
      ],
      admin: { position: 'sidebar', description: 'Team registrations default to "by offer only".' },
    },
    { name: 'summary', type: 'textarea', required: true, maxLength: 220 },
    { name: 'description', type: 'richText' },
    {
      type: 'row',
      fields: [
        { name: 'startDate', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' } } },
        { name: 'endDate', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' } } },
      ],
    },
    { name: 'scheduleNote', type: 'text', admin: { description: 'e.g. "Tuesdays 5–6pm, 8 weeks"' } },
    { name: 'location', type: 'text' },
    { name: 'ageRange', type: 'text', admin: { description: 'e.g. "Ages 6–12" or "U8–U13"' } },
    {
      type: 'row',
      fields: [
        { name: 'minAge', label: 'Youngest age', type: 'number', min: 0, max: 99, admin: { description: 'For the instant age check when booking (blank = read from “Ages”)' } },
        { name: 'maxAge', label: 'Oldest age', type: 'number', min: 0, max: 99 },
      ],
    },
    { name: 'dropOffPickUp', label: 'Drop-off & pick-up', type: 'text', admin: { description: 'e.g. “Drop-off from 8:45am · pick-up at 3:30pm at the clubrooms”' } },
    { name: 'whatToBring', label: 'What to bring', type: 'textarea', admin: { description: 'Shown on the program page, the booking confirmation and the confirmation email' } },
    {
      type: 'row',
      fields: [
        {
          name: 'price',
          type: 'number',
          required: true,
          min: 0,
          defaultValue: 0,
          admin: {
            // Academy terms priced per session don't need a flat price; camps use the full-camp / day prices
            condition: (d) => d?.type !== 'holiday-camp' && !((d?.type === 'academy-term' || d?.type === 'toddler') && d?.pricePerSession != null),
            description: 'AUD incl. GST.',
          },
        },
        {
          name: 'twoNightPricePerSession',
          label: '2 nights a week — price per session (AUD)',
          type: 'number',
          min: 0,
          admin: {
            condition: (d) => d?.type === 'academy-term',
            description: 'Offer 2 nights a week at this price per session (e.g. $20), for age groups with two training times. Leave empty for 1 night only.',
          },
        },
        {
          name: 'pricePerSession',
          label: 'Price per session (AUD) — 1 night a week',
          type: 'number',
          min: 0,
          admin: {
            condition: (d) => d?.type === 'academy-term' || d?.type === 'toddler',
            description: 'Families pay this × the sessions left in their training time (like 1-on-1 terms), e.g. $25 (Academy) or $20 (Mini Ballers).',
          },
        },
        { name: 'capacity', type: 'number', min: 0, admin: { description: 'Camps: places per day' } },
      ],
    },
    {
      type: 'row',
      admin: { condition: (d) => d?.type === 'holiday-camp' },
      fields: [
        { name: 'fullCampPrice', label: 'Full camp price (AUD)', type: 'number', min: 0, admin: { description: 'Every day of the camp. Default $300.' } },
        { name: 'dayPrice', label: 'Price per day (AUD)', type: 'number', min: 0, admin: { description: 'Families can book single days instead. Default $110.' } },
        { name: 'extraCoaches', label: 'Extra coaches', type: 'number', min: 0, max: 20, admin: { description: 'On top of one per group. Blank = the Academy setting (1).' } },
        {
          name: 'timeframe',
          label: 'School holidays',
          type: 'relationship',
          relationTo: 'academy-terms',
          filterOptions: { category: { equals: 'school-holidays' } },
          admin: { description: 'Which school holidays this camp is in' },
        },
      ],
    },
    {
      name: 'campDays',
      label: 'Camp days',
      type: 'array',
      admin: {
        condition: (d) => d?.type === 'holiday-camp',
        description: 'Filled in with every weekday between the start and end dates when the camp is saved — remove any days the camp doesn’t run (e.g. public holidays).',
        initCollapsed: true,
      },
      fields: [
        { type: 'row', fields: [
          { name: 'date', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayOnly', displayFormat: 'EEE d MMM yyyy' } } },
          { name: 'startTime', type: 'text', defaultValue: '09:00', admin: { description: '24-hour, e.g. 09:00' } },
          { name: 'endTime', type: 'text', defaultValue: '15:30', admin: { description: '24-hour, e.g. 15:30' } },
        ] },
      ],
    },
    {
      name: 'priceNote',
      type: 'text',
      admin: { description: 'e.g. "Club fee only — FV fees paid in PlayFootball"' },
    },
    {
      name: 'slots',
      label: 'Bookable time slots',
      type: 'array',
      admin: {
        description: 'For 1-on-1s and trials: families pick one slot. Leave empty for programs with fixed dates.',
        condition: (d) => ['private-session', 'academy-trial'].includes(d?.type),
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'start', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayAndTime' } } },
            { name: 'capacity', type: 'number', defaultValue: 1, min: 1 },
            { name: 'coach', type: 'text' },
          ],
        },
      ],
    },
    {
      name: 'academyTerm',
      label: 'School term',
      type: 'relationship',
      relationTo: 'academy-terms',
      filterOptions: { category: { not_equals: 'school-holidays' } },
      admin: {
        condition: (d) => d?.type === 'academy-term' || d?.type === 'toddler',
        description: 'Start and end dates are taken from this term automatically.',
      },
    },
    {
      type: 'row',
      admin: { condition: (d) => d?.type === 'academy-term' },
      fields: [
        {
          name: 'pricingMode',
          label: 'Pricing',
          type: 'select',
          defaultValue: 'age-groups',
          options: [
            { label: 'Per session (e.g. Terms 2 and 3: $25 a session)', value: 'per-session' },
            { label: 'Per term (e.g. Terms 1 and 4: $400, 2 sessions a week, pro-rata)', value: 'per-term' },
            { label: 'Per session, by age group (from Term 1 2027)', value: 'age-groups' },
          ],
        },
        {
          name: 'perWeek',
          label: 'Sessions a week offered',
          type: 'select',
          defaultValue: '1-2',
          options: [
            { label: '1 or 2 a week', value: '1-2' },
            { label: '1 a week only (e.g. Terms 2 and 3, during the season)', value: '1' },
          ],
        },
        { name: 'termPrice', label: 'Term price (AUD, 2 sessions a week)', type: 'number', min: 0, admin: { condition: (d) => d?.pricingMode === 'per-term', description: 'Late joiners pay pro-rata: term price × sessions left ÷ sessions in the term. Age groups with one training time pay half.' } },
      ],
    },
    {
      name: 'ageGroups',
      label: 'Age groups',
      type: 'array',
      admin: {
        condition: (d) => d?.type === 'academy-term',
        description: 'Players are placed by year of birth. Each group’s days and times are its training times. Prices are per session; a term costs the price × the sessions on the days chosen. New prices only apply to new bookings.',
        initCollapsed: true,
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'label', type: 'text', required: true, admin: { description: 'e.g. U7, U8 & U9' } },
            { name: 'birthYears', label: 'Years of birth', type: 'number', hasMany: true, required: true },
            { name: 'key', type: 'text', admin: { readOnly: true, description: 'Links training times to this group' } },
          ],
        },
        {
          type: 'row',
          fields: [
            { name: 'price1', label: '1 a week (AUD per session)', type: 'number', min: 0 },
            { name: 'price2', label: '2 a week (AUD per session)', type: 'number', min: 0 },
          ],
        },
      ],
    },
    {
      name: 'noSessionDates',
      label: 'No-session dates',
      type: 'array',
      admin: {
        condition: (d) => d?.type === 'academy-term',
        description: 'Dates with no training (e.g. public holidays). Session counts and term prices leave them out.',
        initCollapsed: true,
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'date', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayOnly', displayFormat: 'EEE d MMM yyyy' } } },
            { name: 'reason', type: 'text', admin: { description: 'e.g. Labour Day' } },
            { name: 'groups', label: 'Age groups (blank = all)', type: 'text', hasMany: true, admin: { description: 'Age group keys, e.g. u7' } },
          ],
        },
      ],
    },
    {
      type: 'row',
      admin: { condition: (d) => d?.type === 'academy-year' },
      fields: [
        { name: 'yearPrograms', label: 'Terms in this year', type: 'relationship', relationTo: 'programs', hasMany: true, maxRows: 4, filterOptions: { type: { equals: 'academy-term' } }, admin: { description: 'The four Academy term programs (in order)' } },
        { name: 'discountPct', label: 'Full-year discount (%)', type: 'number', min: 0, max: 100, defaultValue: 10 },
      ],
    },
    {
      type: 'row',
      admin: { condition: (d) => d?.type === 'academy-term' || d?.type === 'toddler' || d?.type === 'academy-year' },
      fields: [
        { name: 'opensAt', label: 'Registrations open', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' }, description: 'A draft program opens by itself at this time. Set by Yearly setup: Term 1 at the chosen time, later terms 2 weeks before the previous term ends.' } },
        { name: 'autoOpen', label: 'Open automatically', type: 'checkbox', defaultValue: true },
      ],
    },
    {
      name: 'weeklySessions',
      label: 'Weekly training nights',
      type: 'array',
      admin: {
        description: 'Academy terms: the nights the program runs. Trial bookings are offered on these nights between the start and end dates.',
        condition: (d) => d?.type === 'academy-term',
      },
      fields: [
        { type: 'row', fields: [
          { name: 'day', type: 'select', required: true, options: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] },
          { name: 'startTime', type: 'text', required: true, admin: { description: '24h, e.g. 17:30' } },
          { name: 'durationMinutes', type: 'number', defaultValue: 75 },
        ] },
        { type: 'row', fields: [
          { name: 'birthYears', label: 'Years of birth', type: 'number', hasMany: true, required: true, admin: { description: 'e.g. 2017, 2018' } },
          { name: 'trialSpots', label: 'Trial spots per age group', type: 'number', defaultValue: 3, min: 0, max: 10 },
        ] },
      ],
    },
    {
      name: 'trialPlacesPerNight',
      label: 'Trial places per age group, per night',
      type: 'number',
      defaultValue: 2,
      min: 0,
      max: 20,
      admin: { condition: (d) => d?.type === 'academy-term' || d?.type === 'toddler', description: 'Trials are offered on every session (its training times). Each player can only book one trial. Mini Ballers: trial places count towards the session’s capacity.' },
    },
    {
      name: 'trialPrice',
      label: 'Trial session price (AUD)',
      type: 'number',
      defaultValue: 0,
      min: 0,
      admin: { condition: (d) => d?.type === 'academy-term' || d?.type === 'toddler', description: '0 = free trial' },
    },
    { name: 'heroImage', type: 'upload', relationTo: 'media' },
  ],
}
