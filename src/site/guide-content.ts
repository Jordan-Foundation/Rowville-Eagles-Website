/**
 * Starter content for "How to use the player portal" (/portal-guide). Loaded into the Guide sections collection the
 * first time the page is opened; Management edits it from then on (Admin → Club → Guide sections).
 * Written from the real screens — button and menu names in **bold** match what families see.
 * `feature` ties a section to an on/off setting: it's hidden while that feature is switched off.
 */
export type GuideFeature = 'none' | 'fplus' | 'referrals' | 'reflections'

export const STARTER_GUIDE: { slug: string; title: string; feature: GuideFeature; body: string }[] = [
  {
    slug: 'getting-started',
    title: 'Getting started',
    feature: 'none',
    body: `Your family account is where you book, pay and keep track of everything for your players.

**Why it's useful:** one login for every program — Rowville Eagles, the Foundation Academy, camps, the shop and more.

### Activate your account (first time)
1. Open the email or text we sent and tap **Open my account** (or the link in the text).
2. Check your name and mobile number, then choose a password (at least 8 characters) and type it again.
3. Tick **I agree to receive service messages…** (this covers bookings, sessions and payments). Ticking the programs and offers box is optional.
4. Tap **Create account**. You'll see "Your account is ready".

![Signing in](/guide/getting-started.jpg)

### Signing in
1. Go to **Login** at the top of the website.
2. Enter your email and password and tap **Log in**.

### Forgotten your password?
1. On the login page, tap **Forgot password?**
2. Enter your email and tap **Email me a link**.
3. Open the email, choose a new password and tap **Save password & continue**.

Prefer not to use a password? Tap **Email me a login link** on the login page — the link works once and lasts 20 minutes.

### Common questions
**My link has expired.** Links last 14 days. The page will offer **Email me a new link** — tap it and we'll send a fresh one.
**I can't find the email.** Check your spam or junk folder, or contact us and we'll resend it.`,
  },
  {
    slug: 'add-to-phone',
    title: 'Add the portal to your phone as an app',
    feature: 'none',
    body: `You can add the portal to your phone's home screen so it opens like an app, and turn on notifications for session reminders and messages.

**Why it's useful:** one tap to your bookings, and notifications when something changes.

![Getting the app](/guide/add-to-phone.jpg)

### iPhone
1. Open the portal in **Safari** (it has to be Safari).
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open the app from your Home Screen and tap **Turn on notifications**, then **Allow**.

### Android
1. Open the portal in **Chrome**.
2. Tap the menu **⋮**, then **Install app** (or **Add to Home screen**) and **Install**.
3. Open the app and tap **Turn on notifications**, then **Allow**.

You'll find step-by-step help with pictures under **My account → Get the app**.

### Common questions
**Why does iPhone need the app on the home screen first?** Apple only allows websites to send notifications once they've been added to the Home Screen (iOS 16.4 or later).
**I said no to notifications.** The app page shows how to turn them back on in your phone's Settings.`,
  },
  {
    slug: 'your-family-account',
    title: 'Your family account',
    feature: 'none',
    body: `One login covers the whole family — every player you look after appears in your account.

**Why it's useful:** all your children's bookings, teams and payments in one place.

### Your players
Your children appear under **Players** on **My account** after their first booking or offer. Tap a name to open their page.

![A player's details](/guide/your-family-account.jpg)

### Update medical, emergency and consent details
1. Go to **My account** and tap your child's name under **Players**.
2. Under **Player details**, update medical or injury notes, the emergency contact and their phone number.
3. Tick or untick photo consent.
4. Tap **Save details**. Coaches see these before each session.

### Adding another child
Children are added when you book them in — choose **Someone else…** under **Who is it for?** on any booking form.

### Common questions
**Can both parents have their own login?** Yes — a second parent or guardian can have their own login to the same family account. Contact the club and we'll set it up.
**How do I change my email or mobile?** Contact the club and we'll update it for you.`,
  },
  {
    slug: 'your-home-screen',
    title: 'Your home screen',
    feature: 'none',
    body: `**My account** is your home screen. It shows what needs doing first, then what's coming up.

![My account](/guide/your-home-screen.jpg)

### What you'll see
- **Payment needed** and **Action needed** — anything waiting for you, such as accepting a place or paying.
- Tasks like **Pick your shirt number** or match reflections.
- **My teams**, **Training groups**, **Trials & selections** and **Tournaments**.
- **Upcoming** sessions (tagged RFA or Club), then **Past sessions** and **Shop orders**.
- On the side: **Players**, **Refer a Friend**, **Book a 1-on-1**, **Shop team kit**, **Messages** and **Communication preferences**.

### Common questions
**Something's missing from Upcoming.** Sessions appear once a booking is confirmed and paid. If you think something's wrong, send us a message.`,
  },
  {
    slug: 'notifications-and-settings',
    title: 'Notifications and settings',
    feature: 'none',
    body: `Choose how we contact you. Messages about your bookings, sessions and payments always come through; programs and offers are up to you.

![Communication preferences](/guide/notifications-and-settings.jpg)

### Change your settings
1. Go to **My account → Communication preferences**.
2. Under **Phone notifications**, tick the ones you want — **Session reminders**, **Changes and cancellations**, **Fixtures and team updates**, **New holiday camps and 1-on-1 times**, **Messages from coaches and the club** and **Progress, badges and reports** — and tap **Save notifications**.
3. Under **Programs, offers & rewards**, switch email and SMS on or off and tap **Save preferences**.

### Common questions
**I replied STOP to a text.** That turns off texts from us. Text **START** to our number to turn them back on.
**The unsubscribe link in an email** stops programs and offers emails only — you'll still get messages about your bookings.`,
  },
  {
    slug: 'joining-the-eagles',
    title: 'Joining the Rowville Eagles',
    feature: 'none',
    body: `Joining is by trial: register, come along, and if your child is offered a place you accept it and pay registration in the portal.

### 1. Register for a trial
1. Go to **Join us → Juniors**.
2. Fill in the player and parent details and choose one or two trial nights.
3. Tap **Book trial** (or **Register interest** if no trial dates are open yet — we'll email you when they are).

![Registering for trials](/guide/joining-the-eagles.jpg)

### 2. At the trial
Bring boots, shin pads and water, and arrive 10 minutes early. That evening we'll email to thank you and tell you the date every family will hear back.

**Missed the trial?** We'll email to ask if you're still interested — tap **Yes, I'm still interested** to see the next trials and book one in a tap.

### 3. Hearing back
All families hear on the same day — the date is in the email after trials.

### 4. Accepting your place
1. Open the offer email and tap the button, or tap **Complete registration →** on **My account**.
2. Choose your **Preferred training nights** and **Preferred game day** (or **No preference – happy with either**). It's a preference, not a guarantee — we do our best to fit everyone in.
3. Check the player details, tick the terms and tap **Pay … & complete registration**.

### 5. Meeting your coach
Once teams are finalised, you'll get an email with your team, coach and training details, and a link to your team page.

### Common questions
**Can I change our training preference?** Yes, until teams are finalised — from the link on **My account**.`,
  },
  {
    slug: 'shirt-numbers',
    title: 'Picking a shirt number',
    feature: 'none',
    body: `After paying registration you pick your player's shirt number in the portal.

### How to pick
1. On **My account**, tap **Pick your shirt number** (or **Pick … 's number →**).
2. Tap a number that isn't greyed out — it's held for you for 10 minutes.
3. Tap **Confirm number …**.

### Good to know
- Number ranges depend on year of birth.
- Number 1 is kept for goalkeeper tops.
- The number stays yours while you're an active player — for both the Academy and the Rowville Eagles.`,
  },
  {
    slug: 'team-page',
    title: 'Your team page',
    feature: 'none',
    body: `Each team has its own page with the notice board, fixtures, training times and Team Chat.

### Find it
Tap your team under **My teams** on **My account**.

### What's there
- **Notice board** — news from your coach and the club.
- **Fixtures** — games and results. A **Reflect** button appears after each game.
- **Training** — days, times and venue.
- **Team Chat** — ask a question and coaches answer.

### Posting in Team Chat
1. Type your question, add more details if you like, and tap **Ask the team**.
2. To answer someone, type in **Write a reply…** and tap **Reply**.

**Please keep it kind** — Team Chat is moderated, and it's for team questions, not private matters. For anything personal, send the club a message instead.`,
  },
  {
    slug: 'match-reflections',
    title: 'Match reflections',
    feature: 'reflections',
    body: `After each game, players look back on how it went — what went well and what to work on.

### How to reflect
1. Tap **Reflect →** on **My account** (or **Reflect** next to the game on your team page).
2. Choose how you felt about the game (optional).
3. Add **3 things you did well** and **3 things to work on** — pick a skill area for each.
4. Add **Your focus for next game** and tap **Submit my reflection**.

Your draft saves as you go, so you can come back later.

### Good to know
- Reflections open 3 hours after kick-off and close 4 days later (or at the next game).
- Tap **Let … do it on their own device** to send your player their own link.
- Past reflections and streaks are under **Match reflections →** on the player's page.`,
  },
  {
    slug: 'rfa-terms',
    title: 'Rowville Foundation Academy (RFA) terms',
    feature: 'none',
    body: `The Academy runs term programs alongside the club season.

### Book a free trial first
Go to **Academy → Book a Free Trial**, choose a trial night and fill in the form — no payment needed.

### Register for a term
1. Find the term under **Camps & Programs** and tap **Book the term**.
2. Choose the training time and **1 night a week** or **2 nights a week**.
3. Tap **Continue to payment** and pay by card.

If a place has been offered to you, tap **Confirm and pay** under **Training groups** on **My account**.

### After you've paid
Every session shows under **Upcoming** on **My account**, and the term's dates are on the program's page.

### How RFA fits with Eagles training
In terms 1 and 4, RFA players train twice a week. In terms 2 and 3, they train twice with their team, plus an optional third RFA session.`,
  },
  {
    slug: 'one-on-one',
    title: 'Booking 1-on-1 sessions',
    feature: 'none',
    body: `Private sessions with an Academy coach.

![1-on-1 coaching](/guide/one-on-one.jpg)

### How to book
1. Go to **Academy → 1-on-1 Coaching**.
2. Choose **Casual session**, **Whole term** (during school terms) or a **Holiday pack** (during school holidays).
3. Tap **See free times →**, pick a time, then **Choose your coach**.
4. Fill in who the session is for and tap **Continue to payment**. Your time is held for 30 minutes while you pay.

For a whole term you can **Pay upfront** or **Pay weekly** (charged 2 days before each session).

### From a coach's link
If your coach sends you a link, it opens with the time already held for you — just fill in the form and pay.

### Changing or cancelling
Open the booking from **My account** and see **Need to change or cancel?** — contact us with your booking reference and we'll sort it out.
- Casual and holiday-pack sessions cancelled 24 hours or more ahead are credited or refunded.
- Bookings close 24 hours before each session.

### When sessions are available
School terms: weekdays 4–9pm, weekends 7am–9pm. School holidays: every day 7am–9pm.`,
  },
  {
    slug: 'small-groups',
    title: 'Small group sessions',
    feature: 'none',
    body: `Small groups of 2–5 players with a coach. Your coach sets up the group and sends you a link.

### Joining a group
1. Open the link from your coach — no login needed.
2. Check the time, place and price.
3. Choose how to pay (for a term group: **Pay for the term now** or **Pay weekly**) and tap **Pay**.

Please pay by the deadline on the page so your player's place is kept.

### Good to know
- Can't make it? Tap the option to let your coach know.
- For a one-off group, you may be offered **Book the whole term together** at a discount — it goes ahead if every family says yes.`,
  },
  {
    slug: 'holiday-camps',
    title: 'Holiday camps',
    feature: 'none',
    body: `Camps run every school holiday.

![Holiday camps](/guide/holiday-camps.jpg)

### How to book
1. Go to **Junior Football → Camps & Programs** and open a holiday camp.
2. Tap **Book now**.
3. Choose **Full camp** (best value) or **Choose days**.
4. Fill in the player, emergency and medical details and tap **Continue to payment**.

To book siblings at the same time, tap **+ Add another child** on the booking form.

### What to bring
Each camp's page lists what to bring, and it's in your booking confirmation email too. Camps run 9am–3:30pm.`,
  },
  {
    slug: 'mini-ballers',
    title: 'Mini Ballers',
    feature: 'none',
    body: `Our toddler program for ages 2–5: 30-minute sessions in small groups, with parents staying to supervise.

### How to book
1. Find Mini Ballers under **Camps & Programs**.
2. Tap **Book a free trial** (one free trial per child) or **Book the term**.
3. Choose a session time and pay by card.`,
  },
  {
    slug: 'tournaments',
    title: 'Tournaments',
    feature: 'none',
    body: `The Academy enters squads in tournaments. Players are selected by year of birth.

### Register interest
Open the tournament and tap **Register interest** — no payment now.

### If you're invited
1. We'll email and text you an invite.
2. Tap **Accept** (or **Accept & pay** if there's a fee) or **Decline** before the reply-by date.
3. If there's a fee, your player's place is confirmed once it's paid.

Your invites also show under **Tournaments** on **My account**.`,
  },
  {
    slug: 'foundation-plus',
    title: 'Foundation+',
    feature: 'fplus',
    body: `Our online training program, with Free, Standard and Premium plans.

### Start your free month
1. Go to **Academy → Foundation+** and tap **Start your free month**.
2. Create your player portal account and choose your plan.

### Manage or cancel
On your player's page, tap **Manage plan** to change your card, plan or cancel. You can cancel any time; there are no part-month refunds.

### Good to know
We email you 7 days before the free month ends. Some shop items are for Foundation+ members only.`,
  },
  {
    slug: 'player-development-report',
    title: 'Player Development Report',
    feature: 'fplus',
    body: `The report tracks your player's skills across six areas: Physical, Passing, Dribbling, Control, Skills and Ball Mastery.

### How it works
1. Open an area to see its levels and stages.
2. Open a stage for the challenge, technique and coaching points.
3. Tap **Send your attempt** to upload a video (up to 90 seconds).
4. A coach checks it: **Verified**, or **Needs another attempt**.

### Badges, leaderboards and challenges
Badges collect in the **Trophy Cabinet**. Leaderboards show **All time** and **This month** (you can hide your player from them). Premium members also get coach feedback and monthly challenges.`,
  },
  {
    slug: 'curriculum-reports',
    title: 'Curriculum reports',
    feature: 'none',
    body: `When the club releases a report, it appears on your player's page under **Reports**.

### Read or save a report
1. Go to **My account** and tap your player.
2. Under **Reports**, tap **Open**.
3. Use **Print / Save as PDF** to keep a copy.

**How to read this report** at the top explains the ratings. Earlier reports are listed underneath.`,
  },
  {
    slug: 'refer-a-friend',
    title: 'Refer a friend',
    feature: 'referrals',
    body: `Invite other families — when they join a qualifying program, your player earns rewards.

### Send an invite
1. Go to **My account → Refer a Friend**.
2. Copy your link or share it (WhatsApp or text), or use **Invite a friend** to send it for you.

### How referrals count
A referral counts once the family has paid and their refund window has passed. You'll see each family's progress under **Families you've invited**.

### Rewards
2 referrals = kit, 4 = bag, 6 = hoodie, 8 = a free 1-on-1, 10 = a free academy term. Tap **Claim** when a reward is ready.`,
  },
  {
    slug: 'shop',
    title: 'Shop',
    feature: 'none',
    body: `Buy club kit, training wear and supporter gear.

![The club shop](/guide/shop.jpg)

### How to buy
1. Go to **Shop** and open an item.
2. Choose the **Size** and **Qty** and tap **Add to cart**.
3. In your cart, choose **Pick up at the club** (free) or **Post**, then tap **Checkout**.

Team kit and members-only items need you to be logged in. Your orders and their status (**Being prepared**, **Ready to collect** and so on) show on **My account**.`,
  },
  {
    slug: 'payments-and-receipts',
    title: 'Payments and receipts',
    feature: 'none',
    body: `All payments are by card through Stripe, our secure payment provider.

### Receipts
Stripe emails your receipt after each payment. Each booking's payments — card payments, credits used and refunds — are on its page (tap the booking on **My account**).

### Invoices
If we send you an invoice, open the link and tap **Pay** — unpaid invoices also show under **Payment needed** on **My account**.

### Refunds
See our [Refunds & cancellations](/policies/refunds) policy. Refunds go back to your card or as session credits.`,
  },
  {
    slug: 'getting-help',
    title: 'Getting help',
    feature: 'none',
    body: `We're here to help.

### Ask us in the portal
Go to **My account → Messages**, write your message and tap **Send**. Replies (and texts to the club number) appear there too.

### Other ways
- Read the [FAQs](/about/faqs).
- Call or text **0495 101 515** (urgent things are best by phone).
- Email **refc.secretary@outlook.com**.

### Reporting a problem
Send us a message with what you were doing and what went wrong — a screenshot helps.`,
  },
]
