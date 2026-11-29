import type { CollectionConfig, Payload } from 'payload'
import { anyone, isStaff } from '../access'
import { STARTER_GUIDE, type GuideFeature } from './guide-content'

/**
 * "How to use the player portal" (/portal-guide): one record per section, edited in the admin (Club → Guide sections).
 * A section tied to a feature is hidden while that feature is switched off.
 */
export const GuideSections: CollectionConfig = {
  slug: 'guide-sections',
  labels: { singular: 'Guide section', plural: 'Guide sections' },
  admin: { group: 'Club', useAsTitle: 'title', defaultColumns: ['title', 'order', 'feature', 'hidden'], description: 'The “How to use the player portal” guide at /portal-guide. Lower Order numbers come first.' },
  access: { read: anyone, create: isStaff, update: isStaff, delete: isStaff },
  defaultSort: 'order',
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'slug', label: 'Link name', type: 'text', required: true, unique: true, admin: { description: 'The section’s link: /portal-guide#this-name. Portal pages link here — change with care.' } },
    { name: 'body', type: 'textarea', required: true, admin: { rows: 18, description: 'Blank line = new paragraph. “### ” starts a small heading. Numbered lines (1. 2. 3.) make steps; “- ” makes a list. **bold**. [link](/path). Pictures: ![caption](/guide/name.jpg).' } },
    { type: 'row', fields: [
      { name: 'order', type: 'number', defaultValue: 100 },
      {
        name: 'feature',
        label: 'Only show when this is on',
        type: 'select',
        defaultValue: 'none',
        options: [
          { label: 'Always show', value: 'none' },
          { label: 'Foundation+ (Show Foundation+ on the website)', value: 'fplus' },
          { label: 'Refer a Friend', value: 'referrals' },
          { label: 'Match Reflections', value: 'reflections' },
        ],
      },
      { name: 'hidden', label: 'Hide this section', type: 'checkbox', defaultValue: false },
    ] },
  ],
}

/** Which tied features are switched on right now. */
export async function featuresOn(p: Payload): Promise<Record<GuideFeature, boolean>> {
  const g = (slug: 'pdr-settings' | 'referral-settings' | 'reflection-settings') => p.findGlobal({ slug, depth: 0, overrideAccess: true }).catch(() => null) as Promise<{ enabled?: boolean | null } | null>
  const [fplus, referrals, reflections] = await Promise.all([g('pdr-settings'), g('referral-settings'), g('reflection-settings')])
  return { none: true, fplus: Boolean(fplus?.enabled), referrals: referrals?.enabled !== false, reflections: reflections?.enabled !== false }
}

/** First visit after this ships: load the starter guide (only when there are no sections at all). */
export async function ensureStarterGuide(p: Payload) {
  const { totalDocs } = await p.count({ collection: 'guide-sections', overrideAccess: true })
  if (totalDocs) return
  let order = 10
  for (const s of STARTER_GUIDE) {
    await p.create({ collection: 'guide-sections', overrideAccess: true, data: { ...s, order } }).catch(() => null)
    order += 10
  }
}

/** Portal page → its guide section, for the small "?" links. */
export const GUIDE_FOR: Record<string, string> = {
  account: 'your-home-screen',
  app: 'add-to-phone',
  preferences: 'notifications-and-settings',
  player: 'your-family-account',
  number: 'shirt-numbers',
  referrals: 'refer-a-friend',
  messages: 'getting-help',
  booking: 'one-on-one',
  selectionPay: 'joining-the-eagles',
  team: 'team-page',
  reflect: 'match-reflections',
  shop: 'shop',
  report: 'curriculum-reports',
}
