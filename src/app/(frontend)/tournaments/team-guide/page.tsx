import Link from 'next/link'
import type { Metadata } from 'next'
import { payload } from '@/lib/payload'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Your tournament team page',
  description: 'How to find your tournament team in the portal: fixtures, the message board, Team Chat, and getting notifications on your phone.',
}

const btn = 'inline-flex min-h-12 items-center justify-center bg-white px-6 text-sm font-semibold uppercase tracking-[0.15em] text-black'
const btn2 = 'inline-flex min-h-12 items-center justify-center border border-line px-6 text-sm font-semibold uppercase tracking-[0.15em]'

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="border border-line p-5 sm:p-6" data-guide-step={n} aria-labelledby={`step-${n}`}>
      <h2 id={`step-${n}`} className="flex items-baseline gap-3 font-display text-2xl font-semibold uppercase tracking-tight">
        <span className="text-muted">{n}</span>{title}
      </h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted [&_strong]:text-ink">{children}</div>
    </section>
  )
}

/**
 * For tournament families (linked from the "first games" email): find the team page, use fixtures, the message board
 * and Team Chat, and add the portal to the phone as an app for notifications. Public, so it works before logging in.
 */
export default async function TeamGuidePage({ searchParams }: { searchParams: Promise<{ team?: string }> }) {
  const sp = await searchParams
  const slug = typeof sp.team === 'string' && /^[a-z0-9-]{1,80}$/.test(sp.team) ? sp.team : null
  const team = slug ? (await (await payload()).find({ collection: 'teams', where: { slug: { equals: slug } }, limit: 1, depth: 0, overrideAccess: true, pagination: false, select: { name: true, slug: true } })).docs[0] : undefined
  const teamHref = team ? `/teams/${team.slug}` : '/account'
  return (
    <div data-brand="academy" data-page-brand="academy" className="min-h-[70vh]">
      <div className="container-x max-w-3xl space-y-6 py-14">
        <header>
          <p className="eyebrow">Rowville Foundation Academy · Tournaments</p>
          <h1 className="mt-3 font-display text-4xl font-semibold uppercase tracking-tight sm:text-5xl">Your team page</h1>
          <p className="mt-3 text-lg text-muted">Everything for your tournament team is on its team page in the portal: the games, messages from the coach and Team Chat. Here’s how to find it, and how to get notifications on your phone.</p>
          {team && <p className="mt-6"><Link href={teamHref} className={btn} data-open-team>Open {team.name}</Link></p>}
        </header>

        <Step n={1} title="Log in">
          <p>Go to <strong>Login</strong> at the top of the website and use the <strong>email we sent the invite to</strong>.</p>
          <p>No password yet? Use the <strong>Create your account</strong> button in our email, or tap <strong>Email me a login link</strong> on the login page. The link works once and lasts 20 minutes.</p>
          <p><Link href={`/login?next=${encodeURIComponent(teamHref)}`} className={btn2}>Log in</Link></p>
        </Step>

        <Step n={2} title="Find your team">
          <p>On <strong>My account</strong>, tap your team under <strong>My teams</strong>. It appears once your player’s place is confirmed (paid).</p>
          <p>The team page has four parts: <strong>Tournament info</strong>, the <strong>Message board</strong>, <strong>Fixtures</strong> and <strong>Team Chat</strong>. Tap a name at the top to jump to it.</p>
        </Step>

        <Step n={3} title="Fixtures">
          <p>Every game is listed with its time, opponent and court or venue. Finals the team only plays if it qualifies are marked <strong>Possible final</strong> until we know.</p>
          <p>Tap <strong>Add fixtures to your phone’s calendar</strong> to have the games in your calendar. They stay up to date if a time or court changes.</p>
        </Step>

        <Step n={4} title="Message board">
          <p>Messages from the coach and the Academy: arrival times, kit, and any changes on the day. Check it the night before and on the morning of each day.</p>
        </Step>

        <Step n={5} title="Team Chat">
          <p>Ask the team a question and the coaches answer there. Type your question and tap <strong>Ask the team</strong>; to answer someone, use <strong>Write a reply…</strong>.</p>
          <p>Please keep it kind. Team Chat is for team questions. For anything private, message the Academy instead.</p>
        </Step>

        <Step n={6} title="Get the app and notifications">
          <p>Add the portal to your phone’s home screen so it opens like an app, then turn on notifications. You’ll get a notification when the coach posts a message or a game changes.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="border border-line p-4" data-guide-device="iphone">
              <h3 className="font-semibold text-ink">iPhone</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                <li>Open the portal in <strong>Safari</strong> (it has to be Safari).</li>
                <li>Tap the <strong>Share</strong> button, then <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
                <li>Open the app from your Home Screen, tap <strong>Turn on notifications</strong>, then <strong>Allow</strong>.</li>
              </ol>
            </div>
            <div className="border border-line p-4" data-guide-device="android">
              <h3 className="font-semibold text-ink">Android</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                <li>Open the portal in <strong>Chrome</strong>.</li>
                <li>Tap the menu <strong>⋮</strong>, then <strong>Install app</strong> (or <strong>Add to Home screen</strong>) and <strong>Install</strong>.</li>
                <li>Open the app, tap <strong>Turn on notifications</strong>, then <strong>Allow</strong>.</li>
              </ol>
            </div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/guide/add-to-phone.jpg" alt="The Get the app page in the portal" className="w-full max-w-md border border-line" loading="lazy" />
          <p>Then check <strong>Fixtures and team updates</strong> is ticked under <strong>My account → Communication preferences → Phone notifications</strong>.</p>
          <p className="flex flex-wrap gap-3"><Link href="/account/app" className={btn} data-get-app>Set up the app</Link><Link href="/account/preferences" className={btn2}>Notification settings</Link></p>
          <p className="text-sm">iPhone needs iOS 16.4 or later, and the app on the Home Screen first, before it can show notifications.</p>
        </Step>

        <p className="text-sm text-muted">More help: the full <Link href="/portal-guide#team-page" className="underline">portal guide</Link>, or reply to our email and we’ll help.</p>
      </div>
    </div>
  )
}
