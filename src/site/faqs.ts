import type { CollectionConfig, Payload } from 'payload'
import { anyone, isStaff } from '../access'

/**
 * FAQs (About Us → FAQs). Management adds, edits, reorders (Order) and hides questions in the admin.
 * Answers use simple formatting: blank line = new paragraph, **bold**, [link text](/path).
 * An answer still holding a [Management to fill in] placeholder stays hidden until it's filled.
 */

export const FAQ_CATEGORIES = [
  { value: 'portal', label: 'Using the player portal' },
  { value: 'joining', label: 'Joining the Rowville Eagles' },
  { value: 'programs', label: 'Programs' },
  { value: 'coaches', label: 'Coaches' },
  { value: 'payments', label: 'Payments' },
  { value: 'referrals', label: 'Referrals' },
] as const

export const slugify = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)

/** Still waiting for Management to fill something in? (e.g. "[Management to fill in.]") */
export const needsFilling = (answer: string) => /\[[^\]]*(fill in|to be confirmed|tbc)[^\]]*\]/i.test(answer)

export const Faqs: CollectionConfig = {
  slug: 'faqs',
  labels: { singular: 'FAQ', plural: 'FAQs' },
  admin: { group: 'Club', useAsTitle: 'question', defaultColumns: ['question', 'category', 'order', 'hidden'], description: 'Shown on About Us → FAQs. Lower “Order” numbers come first within a category.' },
  access: { read: anyone, create: isStaff, update: isStaff, delete: isStaff },
  defaultSort: 'order',
  hooks: {
    beforeChange: [({ data }) => (data?.question && !data.slug ? { ...data, slug: slugify(data.question) } : data)],
  },
  fields: [
    { name: 'question', type: 'text', required: true },
    { name: 'answer', type: 'textarea', required: true, admin: { rows: 6, description: 'Blank line = new paragraph. **bold**. Links: [link text](/portal-guide#getting-started). Anything in [brackets] like “[Management to fill in]” keeps the question hidden.' } },
    { type: 'row', fields: [
      { name: 'category', type: 'select', required: true, defaultValue: 'portal', options: FAQ_CATEGORIES.map((c) => ({ label: c.label, value: c.value })) },
      { name: 'order', type: 'number', defaultValue: 100 },
      { name: 'hidden', label: 'Hide from the website', type: 'checkbox', defaultValue: false },
    ] },
    { name: 'slug', label: 'Link name', type: 'text', unique: true, admin: { description: 'Used in the question’s share link (…/about/faqs#this-name). Made from the question.' } },
  ],
}

export const STARTER_FAQS: { category: (typeof FAQ_CATEGORIES)[number]['value']; question: string; answer: string }[] = [
  { category: 'portal', question: 'How do I use the player portal?', answer: 'Our step-by-step guide covers everything — signing in, adding the app to your phone, bookings, payments and more.\n\n[Read the guide: How to use the player portal](/portal-guide)' },
  { category: 'portal', question: 'How do I add the portal to my phone as an app?', answer: '**iPhone:** open the portal in Safari, tap the **Share** button, then **Add to Home Screen** → **Add**.\n**Android:** in Chrome, tap the menu ⋮, then **Install app** (or **Add to Home screen**).\n\nThen open the app and tap **Turn on notifications**. [Full steps in the guide](/portal-guide#add-to-phone)' },
  { category: 'portal', question: 'I didn’t get my activation email.', answer: 'Check your spam or junk folder first. Your link works for 14 days — if it has expired, the page lets you tap **Email me a new link**. You can also tap **Email me a login link** on the [Member login](/login) page, or contact us and we’ll send a new one.' },
  { category: 'portal', question: 'Can both parents have their own login?', answer: 'Yes. A second parent or guardian can have their own login to the same family account — they’ll see the same players, bookings and payments. Contact the club and we’ll set it up for you.' },
  { category: 'portal', question: 'How do I update my child’s medical or emergency details?', answer: 'Go to **My account**, tap your child’s name under **Players**, update **Player details** (medical notes, emergency contact and phone), then tap **Save details**. Coaches see these before each session.' },
  { category: 'joining', question: 'How do I join the Rowville Eagles?', answer: 'Registration is by trial only. [Register for a trial](/join/juniors), come along, and if your child is offered a spot you’ll get an email to accept the place and pay registration in the portal.' },
  { category: 'joining', question: 'When will I find out if my child was successful?', answer: 'All families hear on the same day, within a week of the first trial session. The exact date is in the email we send after trials.' },
  { category: 'joining', question: 'We missed the trial — can we still join?', answer: 'Yes. Reply to our “still interested?” email (tap **Yes, I’m still interested** to see the next trials), or [register for the next trial](/join/juniors).' },
  { category: 'joining', question: 'Will we get our preferred training night and game day?', answer: 'We ask for your preference when you accept your place — you can also choose **No preference – happy with either**. We do our best to accommodate everyone, but it can’t be guaranteed, as training nights and game days depend on teams, coaches, grounds and the league fixture.' },
  { category: 'joining', question: 'How do shirt numbers work?', answer: 'Pick your number in the portal after paying registration. Number ranges depend on year of birth, number 1 is kept for goalkeepers, and your number stays yours while you’re an active player.' },
  { category: 'programs', question: 'What is the Rowville Foundation Academy (RFA)?', answer: 'Our academy program. In terms 1 and 4, RFA players train twice a week; in terms 2 and 3 they train twice with their team plus an optional third RFA session. [Find out more](/academy)' },
  { category: 'programs', question: 'Can my child be in both the Rowville Eagles and RFA?', answer: 'Yes.' },
  { category: 'programs', question: 'What is Mini Ballers?', answer: 'Our toddler program for ages 2–5: once a week, small groups, 30-minute sessions focused on fun and getting started with football. $20 per session.' },
  { category: 'programs', question: 'When are 1-on-1 sessions available?', answer: 'School terms: weekdays 4–9pm, weekends 7am–9pm. School holidays: every day 7am–9pm. [Book and pay in the portal](/academy/1-on-1).' },
  { category: 'programs', question: 'Do you run holiday camps?', answer: 'Yes, every school holiday. [See camps and book](/programs?type=holiday-camp).' },
  { category: 'programs', question: 'What is the Friday community night?', answer: 'A free Friday night for the club community: a fun game, free dinner, music and dessert.' },
  { category: 'programs', question: 'What is Foundation+?', answer: 'Our online training platform with Free, Standard and Premium options, including a free month of Premium. Access it through the player portal. [Find out more](/foundation-plus)' },
  { category: 'coaches', question: 'Who coaches at the club?', answer: 'All of our coaches are paid and complete extensive professional development. We don’t use volunteer or parent coaches.' },
  { category: 'payments', question: 'How do I pay?', answer: 'By card in the portal. Stripe emails your receipt, and your bookings and their payments are listed in **My account**.' },
  { category: 'payments', question: 'What is your refund / cancellation policy?', answer: '[Management to fill in.]' },
  { category: 'payments', question: 'How much does registration cost?', answer: '[Management to fill in.]' },
  { category: 'referrals', question: 'Do I get anything for referring a friend?', answer: 'Yes. Invite families from the portal, and when they join a qualifying program your child earns rewards: 2 referrals = kit, 4 = bag, 6 = hoodie, 8 = a free 1-on-1, 10 = a free academy term. [Refer a friend](/account/referrals)' },
]

/** First visit after this ships: add the starter questions (only when there are none at all). */
export async function ensureStarterFaqs(p: Payload) {
  const { totalDocs } = await p.count({ collection: 'faqs', overrideAccess: true })
  if (totalDocs) return
  let order = 10
  for (const f of STARTER_FAQS) {
    await p.create({ collection: 'faqs', overrideAccess: true, data: { ...f, order, slug: slugify(f.question) } }).catch(() => null)
    order += 10
  }
}
