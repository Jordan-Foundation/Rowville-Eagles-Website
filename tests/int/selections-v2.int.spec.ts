import { describe, expect, it } from 'vitest'
import { DAY_OPTIONS, finaliseWarnings, isSuccessful, isTrialist, isUnsuccessful, NIGHT_OPTIONS, notPaid, positionGroupOf, prefTags, prefsEditable, prefsReminderDue, readPrefs, SURVEY_WORDING, teamCounts, trialistStage, kindOf, programOf } from '@/selections/flow'
import { DEFAULT_TEMPLATES, OLD_DEFAULTS, SUPERSEDED, fill } from '@/selections/templates'

type S = Parameters<typeof isTrialist>[0]
const e = (status: string, outcomeQueued: string | null = null, extra: Partial<S> = {}) => ({ status, outcomeQueued, ...extra }) as S

describe('trialist → outcome', () => {
  it('a trialist is someone without an outcome', () => {
    expect(isTrialist(e('interested'))).toBe(true)
    expect(isTrialist(e('attended'))).toBe(true)
    expect(isTrialist(e('attended', null, { needsAnotherTrial: true }))).toBe(true) // needs another trial stays on the page
    expect(isTrialist(e('attended', 'successful'))).toBe(false)
    expect(isTrialist(e('attended', 'unsuccessful'))).toBe(false)
  })
  it('successful (queued or sent) → Selected page; unsuccessful → archive', () => {
    expect(isSuccessful(e('attended', 'successful'))).toBe(true)
    expect(isSuccessful(e('offered'))).toBe(true)
    expect(isSuccessful(e('registered'))).toBe(true)
    expect(isSuccessful(e('interested', 'selected'))).toBe(true)
    expect(isUnsuccessful(e('attended', 'unsuccessful'))).toBe(true)
    expect(isUnsuccessful(e('unsuccessful'))).toBe(true)
  })
  it('stages', () => {
    expect(trialistStage(e('interested'), [])).toBe('registered')
    expect(trialistStage(e('trial-booked'), [{ session: 1, attended: false, start: '' }])).toBe('invited')
    expect(trialistStage(e('trial-booked'), [{ session: 1, attended: true, start: '' }])).toBe('attended')
    expect(trialistStage(e('attended', null, { needsAnotherTrial: true }), [])).toBe('another_trial')
  })
  it('program filter maps to round kinds', () => {
    expect(kindOf('rfa')).toBe('tournament')
    expect(kindOf('eagles')).toBe('rowville')
    expect(programOf('tournament')).toBe('rfa')
  })
})

describe('depth chart cards', () => {
  it('NP only for players who haven’t paid; nothing for paid players', () => {
    expect(notPaid({ status: 'offered' })).toBe(true)
    expect(notPaid({ status: 'attended' })).toBe(true) // offer not sent yet
    expect(notPaid({ status: 'registered' })).toBe(false)
  })
  it('survey answers become small tags and team counts', () => {
    expect(prefTags({ prefs: { trainingNights: 'mon_wed', gameDay: 'sat', answeredAt: 'x' } })).toEqual(['Mon/Wed', 'Sat'])
    expect(prefTags({ prefs: { trainingNights: 'none', gameDay: 'sun' } })).toEqual(['Sun'])
    expect(prefTags({})).toEqual([])
    const c = teamCounts([{ prefs: { trainingNights: 'mon_wed', gameDay: 'sat', answeredAt: 'x' } }, { prefs: { trainingNights: 'tue_thu', gameDay: 'sat', answeredAt: 'x' } }, {}])
    expect(c).toEqual({ players: 3, monWed: 1, tueThu: 1, sat: 2, sun: 0, unanswered: 1 })
  })
  it('positions from free text', () => {
    expect(positionGroupOf('Goalkeeper')).toBe('gk')
    expect(positionGroupOf('centre back')).toBe('def')
    expect(positionGroupOf('Midfield')).toBe('mid')
    expect(positionGroupOf('Striker')).toBe('fwd')
    expect(positionGroupOf('')).toBeNull()
  })
})

describe('finalising and the survey', () => {
  const p = (status: string, first: string) => ({ status, player: { firstName: first, lastName: 'X', dateOfBirth: '2016-01-01' } }) as Parameters<typeof finaliseWarnings>[0]['players'][number]
  it('warns about unpaid players, no coach, and no coach message', () => {
    const w = finaliseWarnings({ players: [p('registered', 'Ava'), p('offered', 'Ben')], coachName: null, welcome: null })
    expect(w.join(' ')).toMatch(/1 player hasn’t paid yet \(NP\): Ben/)
    expect(w.join(' ')).toMatch(/No coach assigned/)
    expect(finaliseWarnings({ players: [p('registered', 'Ava')], coachName: 'Sam', welcome: '' }).join(' ')).toMatch(/Sam hasn’t written a welcome message/)
    expect(finaliseWarnings({ players: [p('registered', 'Ava')], coachName: 'Sam', welcome: 'Hi!' })).toEqual([])
  })
  it('preferences are editable until the team is finalised', () => {
    expect(prefsEditable(null)).toBe(true)
    expect(prefsEditable({ finalisedAt: null })).toBe(true)
    expect(prefsEditable({ finalisedAt: '2027-01-01' })).toBe(false)
  })
  it('survey wording says it can’t be guaranteed', () => {
    expect(SURVEY_WORDING).toMatch(/can’t be guaranteed/)
  })
})

describe('outcome templates', () => {
  it('unsuccessful is encouraging and links to RFA terms, camps and 1-on-1s', () => {
    const body = fill(DEFAULT_TEMPLATES.unsuccessful.body, { parent: 'Jo', player: 'Ava', ageGroup: '2016s', siteUrl: 'https://x' })
    expect(body).toMatch(/^Thank you for trialling with Rowville Eagles/)
    expect(body).toMatch(/https:\/\/x\/programs\?type=academy-term/)
    expect(body).toMatch(/holiday-camp/)
    expect(body).toMatch(/1-on-1/)
  })
  it('successful explains next steps and doesn’t need a team yet', () => {
    expect(DEFAULT_TEMPLATES.successful.body).not.toMatch(/\{team\}/)
    expect(DEFAULT_TEMPLATES.successful.body).toMatch(/\{deadline\}/)
    expect(OLD_DEFAULTS.successful.body).toMatch(/\{team\}/)
  })
})

describe('preferences asked when the family accepts', () => {
  it('both questions offer "No preference – happy with either"', () => {
    expect(NIGHT_OPTIONS.map((o) => o.label)).toEqual(['Monday & Wednesday', 'Tuesday & Thursday', 'No preference – happy with either'])
    expect(DAY_OPTIONS.map((o) => o.label)).toEqual(['Saturday', 'Sunday', 'No preference – happy with either'])
  })
  it('reads both answers; anything missing or unknown is refused', () => {
    const f = (o: Record<string, string>) => (k: string) => o[k]
    expect(readPrefs(f({ trainingNights: 'none', gameDay: 'sun' }))).toEqual({ trainingNights: 'none', gameDay: 'sun' })
    expect(readPrefs(f({ trainingNights: 'mon_wed' }))).toBeNull()
    expect(readPrefs(f({ trainingNights: 'fri', gameDay: 'sat' }))).toBeNull()
  })
  it('one reminder: paid Rowville registration, unanswered, 2+ days after paying, 9am–7pm, team not finalised', () => {
    const now = new Date('2027-02-10T03:00:00Z')
    const base = { kind: 'rowville', status: 'registered', paidAt: '2027-02-07T03:00:00Z', prefs: {} } as never as Parameters<typeof prefsReminderDue>[0]
    const due = (e: Partial<typeof base>, o: Partial<{ finalised: boolean; localHour: number; now: Date }> = {}) => prefsReminderDue({ ...base, ...e } as typeof base, { finalised: false, now, localHour: 14, ...o })
    expect(due({})).toBe(true)
    expect(due({ paidAt: '2027-02-09T03:00:00Z' })).toBe(false) // only a day ago
    expect(due({ prefs: { answeredAt: '2027-02-08T00:00:00Z' } })).toBe(false)
    expect(due({ prefs: { remindedAt: '2027-02-09T00:00:00Z' } })).toBe(false) // never twice
    expect(due({ status: 'offered' })).toBe(false) // not paid: the payment reminders cover them
    expect(due({ kind: 'tournament' })).toBe(false)
    expect(due({}, { finalised: true })).toBe(false)
    expect(due({}, { localHour: 8 })).toBe(false)
    expect(due({}, { localHour: 19 })).toBe(false)
  })
  it('offer email: preferences are part of accepting; rounds holding the old wording get the new one', () => {
    expect(DEFAULT_TEMPLATES.successful.body).toMatch(/accept the place: tell us your preferred training nights and game day \(or that you’re happy with either\), then complete registration and payment/)
    expect(SUPERSEDED.successful?.body?.[0]).toMatch(/Pick \{player\}’s shirt number and tell us your preferred training nights/)
    expect(SUPERSEDED.successful?.body).not.toContain(DEFAULT_TEMPLATES.successful.body)
  })
})
