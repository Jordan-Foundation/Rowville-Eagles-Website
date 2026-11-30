import { describe, expect, it } from 'vitest'
import { dobDay, findKnown, indexBy } from '@/imports/known-players'

describe('known players (import duplicate warnings)', () => {
  it('reads stored dates of birth as the calendar day', () => {
    expect(dobDay('2015-03-04')).toBe('2015-03-04')
    expect(dobDay('2015-03-04T00:00:00.000Z')).toBe('2015-03-04')
    expect(dobDay('2015-03-03T13:00:00.000Z')).toBe('2015-03-04') // Melbourne midnight (AEDT)
    expect(dobDay('2015-07-03T14:00:00.000Z')).toBe('2015-07-04') // Melbourne midnight (AEST)
    expect(dobDay(null)).toBeNull()
    expect(dobDay('nonsense')).toBeNull()
  })

  const index = indexBy([
    { first: 'Mia', last: 'Smith', dob: '2015-03-04', email: 'mum@x.com' },
    { first: 'Mia', last: 'Jones', dob: '2015-03-04', email: 'other@x.com' },
    { first: 'Leo', last: '-', dob: '2016-01-01', email: 'leo@x.com' },
  ])

  it('matches first name + DOB + last name, whatever the email or capitals', () => {
    expect(findKnown(index, { first: 'mia', last: 'SMITH', dob: '2015-03-04' }).map((k) => k.email)).toEqual(['mum@x.com'])
  })
  it('a different date of birth or first name is a different child', () => {
    expect(findKnown(index, { first: 'Mia', last: 'Smith', dob: '2015-03-05' })).toEqual([])
    expect(findKnown(index, { first: 'Maya', last: 'Smith', dob: '2015-03-04' })).toEqual([])
  })
  it('a missing last name on either side matches on first name + DOB', () => {
    expect(findKnown(index, { first: 'Mia', last: '', dob: '2015-03-04' })).toHaveLength(2)
    expect(findKnown(index, { first: 'Leo', last: 'Brown', dob: '2016-01-01' })).toHaveLength(1)
  })
  it('no DOB, no match', () => {
    expect(findKnown(index, { first: 'Mia', last: 'Smith', dob: null })).toEqual([])
  })
})
