import type { Payload } from 'payload'
import type { RfaTournament, Team, TournamentInvite, TournamentSquad, User } from '@/payload-types'
import { localYmd } from '@/lib/time'
import { formatDate } from '@/lib/format'
import { timeWord } from '@/lib/follow-up-rules'
import { siteUrl } from '@/lib/payments'
import { TournamentError } from './service'

type Game = Pick<NonNullable<Team['fixtures']>[number], 'startsAt' | 'opponent' | 'venue' | 'round' | 'possible'>

const q = { overrideAccess: true, depth: 0 } as const
const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Plain characters only, so a text stays in the cheap SMS encoding. */
const plain = (x: string) => x.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[  ]/g, ' ').replace(/·/g, '-')

/**
 * Pure: the team's first day of games still to come (Melbourne date), possible finals left out.
 * Games that started up to 6 hours ago still count, so it works on the morning of the first day.
 */
export function firstGames(fixtures: Game[] | null | undefined, now = new Date()) {
  const from = now.getTime() - 6 * 3_600_000
  const upcoming = (fixtures ?? []).filter((f) => !f.possible && Date.parse(f.startsAt) >= from).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
  if (!upcoming.length) return null
  const day = localYmd(new Date(upcoming[0].startsAt))
  return { day, label: formatDate(upcoming[0].startsAt, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''), short: formatDate(upcoming[0].startsAt, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''), games: upcoming.filter((f) => localYmd(new Date(f.startsAt)) === day) }
}

/** "9:30am vs Bulleen Lions · Court 2 (Pool A)" */
export const gameLine = (g: Game) => `${timeWord(new Date(g.startsAt))} vs ${g.opponent}${g.venue ? ` · ${g.venue}` : ''}${g.round ? ` (${g.round})` : ''}`

/** The text message: the first day's games, arrival time and the team page link. */
export function firstGamesSms(o: { team: string; day: string; games: Game[]; arrive?: string | null; url: string }) {
  return plain(`Foundation Academy: ${o.team} first games ${o.day}: ${o.games.map(gameLine).join('; ')}.${o.arrive ? ` ${o.arrive.replace(/\.$/, '')}.` : ''} All fixtures and updates: ${o.url}`)
}

export const teamGuideUrl = (slug?: string | null) => `${siteUrl()}/tournaments/team-guide${slug ? `?team=${encodeURIComponent(slug)}` : ''}`

/** Confirmed (paid) places in the squad, grouped by family: account id → player first names. */
export function confirmedFamilies(invites: Pick<TournamentInvite, 'status' | 'account' | 'playerName'>[]) {
  const fam = new Map<number, string[]>()
  for (const i of invites) {
    const a = rel(i.account)
    if (i.status !== 'paid' || !a) continue
    fam.set(a, [...(fam.get(a) ?? []), (i.playerName ?? '').split(' ')[0] || 'your player'])
  }
  return fam
}
const names = (list: string[]) => { const xs = [...list].sort((a, b) => a.localeCompare(b)); return xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] }

/**
 * Send the first games to every confirmed family in the squad: email (with the team page and the how-to guide),
 * a text and an app notification, as chosen. Between 9pm and 9am they're held and go out at 9am.
 */
export async function sendFirstGames(p: Payload, squadId: number, o: { email: boolean; sms: boolean; push: boolean; note?: string | null }, now = new Date()) {
  if (!o.email && !o.sms && !o.push) throw new TournamentError('Choose email, text and/or app notification.')
  const s = (await p.findByID({ ...q, collection: 'tournament-squads', id: squadId })) as TournamentSquad
  const t = (await p.findByID({ ...q, collection: 'rfa-tournaments', id: rel(s.tournament)! })) as RfaTournament
  const team = s.team ? ((await p.findByID({ ...q, collection: 'teams', id: rel(s.team)!, disableErrors: true })) as Team | null) : null
  const fg = team ? firstGames(team.fixtures, now) : null
  if (!team || !fg) throw new TournamentError('There are no games coming up on the team page yet. Upload the fixtures first.')
  const { docs: invites } = await p.find({ ...q, collection: 'tournament-invites', where: { squad: { equals: s.id }, status: { equals: 'paid' } }, limit: 500, pagination: false })
  const families = confirmedFamilies(invites)
  if (!families.size) throw new TournamentError('No confirmed players yet, so there’s nobody to send to.')
  const note = o.note?.trim().slice(0, 600) || ''
  const teamUrl = `${siteUrl()}/teams/${team.slug}`
  const smsBody = firstGamesSms({ team: s.name, day: fg.short, games: fg.games, arrive: t.arrivalTime, url: teamUrl })
  const { sendEmail } = await import('@/lib/email')
  const { sendSms, toE164 } = await import('@/lib/sms')
  const { emailLayout } = await import('@/lib/email-templates')
  const { accountLink } = await import('@/lib/accounts')
  const { notifyMany } = await import('@/lib/app-install')
  const { sendContext, isQuietHour } = await import('@/lib/cron-context')
  const held = isQuietHour(now)
  let emails = 0
  let texts = 0
  let pushed = 0
  // Families hear from us 9am–9pm: pressed overnight, everything waits for 9am
  await sendContext.run({ kind: 'hold', source: `first-games:${s.id}`, now }, async () => {
    const texted = new Set<string>()
    for (const [accountId, kids] of families) {
      const parent = (await p.findByID({ ...q, collection: 'users', id: accountId, disableErrors: true })) as User | null
      if (!parent) continue
      const { docs: others } = await p.find({ ...q, collection: 'users', where: { familyAccount: { equals: accountId } }, limit: 5, pagination: false })
      const people = [parent, ...others]
      const who = names(kids)
      if (o.email) {
        for (const u of people) {
          const acct = u.activated ? null : await accountLink(p, u)
          const ok = await sendEmail(p, {
            to: u.email,
            subject: `${s.name}: first games ${fg.short} — ${t.name}`,
            sender: 'academy',
            userId: u.id,
            html: emailLayout('academy', [
              {
                heading: `${s.name}: first games`,
                intro: `Here are ${esc(who)}’s first games at <strong>${esc(t.name)}</strong> on <strong>${esc(fg.label)}</strong>.${note ? `<br><br>${esc(note).replace(/\n/g, '<br>')}` : ''}`,
                rows: [...(t.arrivalTime ? ([['Arrive', t.arrivalTime]] as [string, string][]) : []), ...fg.games.map((g) => [timeWord(new Date(g.startsAt)), `vs ${g.opponent}${g.venue ? ` · ${g.venue}` : ''}${g.round ? ` (${g.round})` : ''}`] as [string, string])],
                cta: { label: 'Open the team page', href: teamUrl },
                after: 'All the games, times and any changes are on the team page, along with messages from the coach and Team Chat.',
              },
              {
                heading: 'Using the team page and the app',
                intro: 'Our short guide shows how to find the fixtures, the message board and Team Chat, and how to add the portal to your phone as an app so you get a notification when something changes.',
                cta: { label: 'How to use the team page', href: teamGuideUrl(team.slug) },
              },
              ...(acct ? [{ heading: 'Your family account', intro: 'Set up your account (it takes a minute) to see the team page, fixtures and messages.', cta: acct }] : []),
            ]),
          }).catch((e) => { p.logger.error({ err: e, msg: `First games email (squad ${s.id}) failed` }); return false })
          if (ok) emails++
        }
      }
      if (o.sms) {
        for (const u of people) {
          const to = toE164(u.phone)
          if (!to || texted.has(to)) continue
          texted.add(to)
          const r = await sendSms(p, { to, body: smsBody, kind: 'service', optedOut: u.smsOptOut, userId: u.id }).catch((e) => { p.logger.error({ err: e, msg: `First games text (squad ${s.id}) failed` }); return null })
          if (r && (r.sent || r.reason === 'held_until_morning')) texts++
        }
      }
      if (o.push) pushed += await notifyMany(p, people.map((u) => u.id), 'teams', { title: `${s.name}: first games ${fg.short}`, body: `${fg.games.map(gameLine).join(' · ')}${t.arrivalTime ? ` · ${t.arrivalTime}` : ''}`.slice(0, 180), url: `/teams/${team.slug}`, tag: `first-games-${s.id}` })
    }
  })
  const how = [o.email && `${emails} email${emails === 1 ? '' : 's'}`, o.sms && `${texts} text${texts === 1 ? '' : 's'}`, o.push && (held ? 'app notifications' : `${pushed} app notification${pushed === 1 ? '' : 's'}`)].filter(Boolean).join(', ')
  const summary = `${families.size} famil${families.size === 1 ? 'y' : 'ies'} · ${how}${held ? ' (held until 9am)' : ''}`
  await p.update({ ...q, collection: 'tournament-squads', id: s.id, data: { firstGamesSentAt: now.toISOString(), firstGamesSent: summary } })
  return { families: families.size, emails, texts, pushed, held, summary }
}
