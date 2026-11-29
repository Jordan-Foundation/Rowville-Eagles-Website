import { describe, expect, it } from 'vitest'
import {
  attendanceComplete,
  bodyHtml,
  classify,
  familyBatches,
  interestStep,
  joinNames,
  merge,
  outcomeReleaseAt,
  postTrialSendAt,
  reminderBody,
  remindersDue,
  reminderText,
  selectionChip,
  selectionDates,
  selectionProgress,
  DEFAULT_POST_TRIAL,
} from '@/selections/trial-groups'

// Feb 2027 is daylight saving in Melbourne: UTC+11
const mel = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00+11:00`)

describe('selection deadline and decision date', () => {
  it('Tue + Thu trials starting Tue 2 Feb → due Mon 8 Feb 11:59pm, families told Tue 9 Feb at 9am', () => {
    const d = selectionDates(mel('2027-02-02', '17:00'))
    expect(d.dueYmd).toBe('2027-02-08')
    expect(d.decisionYmd).toBe('2027-02-09')
    expect(new Date(d.dueAt).toISOString()).toBe(new Date('2027-02-08T23:59:59+11:00').toISOString())
    expect(outcomeReleaseAt(d.decisionYmd)).toBe(mel('2027-02-09', '09:00').toISOString())
  })
  it('single Saturday trial → due the following Friday 11:59pm', () => {
    const d = selectionDates(mel('2027-02-06', '09:00'))
    expect(d.dueYmd).toBe('2027-02-12')
    expect(d.decisionYmd).toBe('2027-02-13')
  })
  it('the number of days is a setting', () => {
    expect(selectionDates(mel('2027-02-02', '17:00'), 10).dueYmd).toBe('2027-02-11')
  })
})

describe('after-trial emails', () => {
  it('go at 7pm that evening, or 2 hours after attendance is complete if later', () => {
    expect(postTrialSendAt(mel('2027-02-04', '16:00'))).toBe(mel('2027-02-04', '19:00').toISOString())
    expect(postTrialSendAt(mel('2027-02-04', '18:15'))).toBe(mel('2027-02-04', '20:15').toISOString())
  })
  it('attendance is complete when every night is done — or marked complete by hand', () => {
    expect(attendanceComplete([{ attendanceDoneAt: 'x' }, { attendanceDoneAt: null }])).toBe(false)
    expect(attendanceComplete([{ attendanceDoneAt: 'x' }, { attendanceDoneAt: 'y' }])).toBe(true)
    expect(attendanceComplete([{ attendanceDoneAt: 'x' }, { attendanceDoneAt: null }], '2027-02-04')).toBe(true)
    expect(attendanceComplete([])).toBe(false)
  })
  it('present at one or more nights → attended; at none → did not attend; withdrawn → no email', () => {
    const rows = classify([
      { id: 1, status: 'attended', attended: true, email: 'a@x.com', parent: 'Jo', player: 'Tue only' },
      { id: 2, status: 'trial-booked', attended: false, email: 'b@x.com', parent: 'Kim', player: 'Absent both' },
      { id: 3, status: 'withdrawn', attended: false, email: 'c@x.com', parent: 'Sam', player: 'Withdrew' },
    ])
    expect(rows.map((r) => [r.player, r.kind])).toEqual([['Tue only', 'attended'], ['Absent both', 'missed']])
  })
  it('siblings in the same group get one email naming both', () => {
    const b = familyBatches([
      { id: 1, kind: 'attended', email: 'Fam@x.com', parent: 'Jo', player: 'Ava' },
      { id: 2, kind: 'attended', email: 'fam@x.com ', parent: 'Jo', player: 'Max' },
      { id: 3, kind: 'missed', email: 'fam@x.com', parent: 'Jo', player: 'Zoe' },
    ])
    expect(b).toHaveLength(2)
    expect(b.find((x) => x.kind === 'attended')).toMatchObject({ names: 'Ava and Max', ids: [1, 2] })
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C')
  })
  it('templates: merge fields, bold, paragraphs, buttons placeholder; the reminder changes the first line', () => {
    const t = merge(DEFAULT_POST_TRIAL.attendedBody, { parent_first_name: 'Jo', player_names: 'Ava', group_name: 'U10 Boys', decision_date: 'Tuesday 9 February', club_phone: '0495 101 515' })
    expect(t).toMatch(/^Hi Jo,/)
    expect(t).toMatch(/hear from us on \*\*Tuesday 9 February\*\*/)
    expect(bodyHtml(t)).toMatch(/<strong>Tuesday 9 February<\/strong>/)
    expect(bodyHtml('One\n\n{{buttons}}\n\nTwo', '<b>BTN</b>')).toBe('<p style="margin:0 0 14px">One</p><b>BTN</b><p style="margin:0 0 14px">Two</p>')
    const r = reminderBody(DEFAULT_POST_TRIAL.missedBody, DEFAULT_POST_TRIAL.missedReminderFirstLine)
    expect(r.split('\n\n')[1]).toBe(DEFAULT_POST_TRIAL.missedReminderFirstLine)
    expect(r).toMatch(/\{\{buttons\}\}/)
  })
  it('"still interested?": one reminder after 5 days, then No response 5 days later', () => {
    const sent = '2027-02-04T08:00:00Z'
    expect(interestStep({ sentAt: sent, now: new Date('2027-02-08T08:00:00Z') })).toBeNull()
    expect(interestStep({ sentAt: sent, now: new Date('2027-02-09T08:00:00Z') })).toBe('remind')
    expect(interestStep({ sentAt: sent, reminderAt: '2027-02-09T08:00:00Z', now: new Date('2027-02-13T08:00:00Z') })).toBeNull()
    expect(interestStep({ sentAt: sent, reminderAt: '2027-02-09T08:00:00Z', now: new Date('2027-02-14T08:00:00Z') })).toBe('no-response')
    expect(interestStep({ sentAt: sent, response: 'yes', now: new Date('2027-03-01T00:00:00Z') })).toBeNull()
  })
})

describe('selection progress, chips and reminders', () => {
  it('only players who attended count; complete when they all have an outcome', () => {
    expect(selectionProgress([{ attended: true, decided: true }, { attended: true, decided: false }, { attended: false, decided: false }])).toEqual({ total: 2, decided: 1, left: 1, complete: false })
    expect(selectionProgress([{ attended: true, decided: true }, { attended: false, decided: false }]).complete).toBe(true)
  })
  it('status chip', () => {
    const due = '2027-02-08'
    expect(selectionChip({ dueYmd: due, complete: false, now: mel('2027-02-05', '10:00') })).toBe('on-track')
    expect(selectionChip({ dueYmd: due, complete: false, now: mel('2027-02-06', '10:00') })).toBe('due-2')
    expect(selectionChip({ dueYmd: due, complete: false, now: mel('2027-02-08', '10:00') })).toBe('due-today')
    expect(selectionChip({ dueYmd: due, complete: false, now: mel('2027-02-09', '10:00') })).toBe('overdue')
    expect(selectionChip({ dueYmd: due, complete: true, now: mel('2027-02-09', '10:00') })).toBe('complete')
  })
  const g = { attendanceCompleteAt: mel('2027-02-04', '19:30').toISOString(), meetingAt: null as string | null, dueYmd: '2027-02-08', decisionYmd: '2027-02-09', complete: false, released: false, sent: [] as string[] }
  it('on schedule: done → set the meeting (24h) → due in 2 days → due tonight → overdue → decision day', () => {
    expect(remindersDue(g, mel('2027-02-04', '20:07'))).toEqual(['done'])
    expect(remindersDue({ ...g, sent: ['done'] }, mel('2027-02-05', '20:07'))).toEqual(['meeting-set'])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set'] }, mel('2027-02-06', '08:07'))).toEqual([])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set'] }, mel('2027-02-06', '09:07'))).toEqual(['due-2'])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set', 'due-2'] }, mel('2027-02-08', '09:07'))).toEqual(['due-0'])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set', 'due-2', 'due-0'] }, mel('2027-02-09', '09:07'))).toEqual(['overdue-2027-02-09', 'x-am'])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set', 'due-2', 'due-0', 'overdue-2027-02-09', 'x-am'] }, mel('2027-02-09', '15:07'))).toEqual(['x-pm'])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set', 'due-2', 'due-0', 'overdue-2027-02-09', 'x-am', 'x-pm'] }, mel('2027-02-10', '09:07'))).toEqual(['overdue-2027-02-10'])
  })
  it('meeting set → reminder the day before at 9am, and no "set the meeting" nag', () => {
    const m = { ...g, meetingAt: mel('2027-02-07', '18:00').toISOString(), sent: ['done'] }
    expect(remindersDue(m, mel('2027-02-05', '20:07'))).toEqual([])
    expect(remindersDue(m, mel('2027-02-06', '09:07'))).toEqual(['meeting-eve', 'due-2'])
  })
  it('stop once selection is complete; decision-day alert stops once released; switched-off reminders skipped', () => {
    expect(remindersDue({ ...g, complete: true, sent: ['done'] }, mel('2027-02-09', '15:07'))).toEqual([])
    expect(remindersDue({ ...g, released: true, sent: ['done', 'meeting-set', 'due-2', 'due-0', 'overdue-2027-02-09'] }, mel('2027-02-09', '15:07'))).toEqual([])
    expect(remindersDue({ ...g, sent: ['done', 'meeting-set'] }, mel('2027-02-06', '09:07'), { off: ['due-2'] })).toEqual([])
  })
  it('wording includes the counts', () => {
    expect(reminderText('due-2', { group: 'U10 Boys', dueLabel: 'Mon 8 Feb 11:59pm', decisionLabel: 'Tuesday 9 February', left: 3, total: 18 })).toEqual({ title: 'U10 Boys selection due in 2 days', body: '3 of 18 trialists still need an outcome.' })
    expect(reminderText('done', { group: 'U10 Boys', dueLabel: 'Mon 8 Feb 11:59pm', decisionLabel: 'Tuesday 9 February', left: 18, total: 18 }).body).toBe('Selection due Mon 8 Feb 11:59pm. Families told they’ll hear on Tuesday 9 February.')
  })
})
