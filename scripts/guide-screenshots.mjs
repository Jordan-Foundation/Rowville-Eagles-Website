/**
 * Regenerates the pictures in the portal guide (public/guide/*.jpg) from the real screens.
 *
 *   npm run dev            (with the seeded local database — never the live site)
 *   npm run guide:screenshots
 *
 * It signs in as the local seed admin, creates a demo family (made-up names, @example.com), then captures each
 * screen at phone size with numbered markers matching the guide's steps. No real family data is used.
 * BASE_URL / ADMIN_EMAIL / ADMIN_PASSWORD can be set to point at another *local* copy.
 */
import { chromium, request } from 'playwright'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
if (!/localhost|127\.0\.0\.1/.test(BASE)) throw new Error('Screenshots use demo data — run this against a local copy only.')
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@rowvilleeagles.local', password: process.env.ADMIN_PASSWORD || 'change-me-now' }
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'guide')
mkdirSync(OUT, { recursive: true })

const DEMO = { email: 'demo.family@example.com', password: 'Demo-family-2027', firstName: 'Sam', lastName: 'Demo', phone: '0400 000 000' }

/** Numbered markers next to the elements a guide's steps talk about. */
async function callouts(page, selectors) {
  await page.evaluate((sels) => {
    document.querySelectorAll('[data-guide-callout]').forEach((n) => n.remove())
    sels.forEach((sel, i) => {
      const el = document.querySelector(sel)
      if (!el) return
      const r = el.getBoundingClientRect()
      const b = document.createElement('div')
      b.setAttribute('data-guide-callout', '')
      b.textContent = String(i + 1)
      Object.assign(b.style, { position: 'absolute', left: `${Math.max(4, r.left + window.scrollX - 14)}px`, top: `${Math.max(4, r.top + window.scrollY - 14)}px`, width: '28px', height: '28px', borderRadius: '999px', background: '#ca272c', color: '#fff', font: 'bold 15px/28px Arial,sans-serif', textAlign: 'center', zIndex: 99999, boxShadow: '0 0 0 3px #fff' })
      document.body.appendChild(b)
    })
  }, selectors)
}

async function shot(page, name, url, selectors = [], scrollTo) {
  await page.goto(BASE + url, { waitUntil: 'networkidle' })
  await page.addStyleTag({ content: 'nextjs-portal, [data-nextjs-toast] { display: none !important; }' })
  if (scrollTo) await page.locator(scrollTo).first().scrollIntoViewIfNeeded().catch(() => null)
  await page.waitForTimeout(300)
  await callouts(page, selectors)
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 72 })
  console.log(`  ✓ ${name}.jpg`)
}

const api = await request.newContext({ baseURL: BASE })
const login = await api.post('/api/users/login', { data: ADMIN })
if (!login.ok()) throw new Error('Could not sign in as the local admin — is the dev server running with the seed data?')
const json = async (r) => (await r).json()
// Demo family (reused if it already exists)
let user = (await json(api.get(`/api/users?where[email][equals]=${encodeURIComponent(DEMO.email)}&depth=0`))).docs[0]
if (!user) user = (await json(api.post('/api/users', { data: { ...DEMO, activated: true, roles: ['parent'] } }))).doc
let kid = (await json(api.get(`/api/participants?where[account][equals]=${user.id}&depth=0`))).docs[0]
if (!kid) kid = (await json(api.post('/api/participants', { data: { firstName: 'Riley', lastName: 'Demo', dateOfBirth: '2016-05-05', account: user.id, football: { currentClub: 'Rowville Eagles', position: 'Midfield' }, medical: { emergencyContact: 'Alex Demo', emergencyPhone: '0400 000 001' } } }))).doc

const browser = await chromium.launch()
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }

// Signed out
const out = await (await browser.newContext(phone)).newPage()
await shot(out, 'getting-started', '/login', ['[name=email]', '[name=password]', 'button[type=submit]'])
await shot(out, 'joining-the-eagles', '/join/juniors', ['[name=playerFirstName]', 'form button[type=submit]'], '[name=playerFirstName]')
await shot(out, 'one-on-one', '/academy/1-on-1', ['[data-hero-cta] a'])
await shot(out, 'holiday-camps', '/programs?type=holiday-camp', ['main a[href^="/programs/"]'])
await shot(out, 'shop', '/shop', ['main a[href^="/shop/"]'])

// Signed in as the demo family
const fam = await (await browser.newContext(phone)).newPage()
await fam.goto(BASE + '/login')
await fam.fill('[name=email]', DEMO.email)
await fam.fill('[name=password]', DEMO.password)
await Promise.all([fam.waitForURL((u) => !u.pathname.startsWith('/login')), fam.click('button[type=submit]')])
await shot(fam, 'your-home-screen', '/account', ['h1', 'a[href^="/account/players/"]'])
await shot(fam, 'add-to-phone', '/account/app', ['h1'])
await shot(fam, 'your-family-account', `/account/players/${kid.id}`, ['[name=emergencyName], [name=emergencyContact]', 'button[type=submit]'], 'button[type=submit]')
await shot(fam, 'notifications-and-settings', '/account/preferences', ['main button[type=submit]'], 'main button[type=submit]')
await browser.close()
console.log(`Saved to ${OUT}`)
