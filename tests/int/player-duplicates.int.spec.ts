import { describe, expect, it } from 'vitest'
import { duplicateGroups, pickPrimary, sameChild, type ChildRecord } from '@/players/duplicates'

const kid = (id: number, firstName: string, lastName: string, dateOfBirth: string | null, extra: Partial<ChildRecord> = {}): ChildRecord => ({ id, firstName, lastName, dateOfBirth, ...extra })
const MEL = '2016-03-02T13:00:00.000Z' // 3 March 2016, midnight in Melbourne
const UTC = '2016-03-03T00:00:00.000Z' // 3 March 2016, midnight UTC

describe('Same child, different records', () => {
  it('same name and birthday, however it was typed or stored', () => {
    expect(sameChild(kid(1, 'Sam', 'Lee', MEL), kid(2, ' sam ', 'LEE', UTC))).toBe(true)
    expect(sameChild(kid(1, 'Zoë', "O'Brien", UTC), kid(2, 'Zoe', 'OBrien', UTC))).toBe(true)
    expect(sameChild(kid(1, 'Mia-Rose', 'Ng', UTC), kid(2, 'Mia Rose', 'Ng', UTC))).toBe(true)
  })
  it('short forms, a surname typo or a double-barrelled surname', () => {
    expect(sameChild(kid(1, 'Sam', 'Lee', UTC), kid(2, 'Samuel', 'Lee', UTC))).toBe(true)
    expect(sameChild(kid(1, 'Oliver', 'Thompson', UTC), kid(2, 'Oliver', 'Thomson', UTC))).toBe(true)
    expect(sameChild(kid(1, 'Ava', 'Smith-Jones', UTC), kid(2, 'Ava', 'Smith', UTC))).toBe(true)
    expect(sameChild(kid(1, 'Ava', 'Smith', '2016-03-04T00:00:00.000Z'), kid(2, 'Ava', 'Smith', UTC))).toBe(true) // a day out
  })
  it('different children are kept apart', () => {
    expect(sameChild(kid(1, 'Sam', 'Lee', UTC), kid(2, 'Sam', 'Lee', '2016-03-06T00:00:00.000Z'))).toBe(false) // different birthday
    expect(sameChild(kid(1, 'Liam', 'Lee', UTC), kid(2, 'Noah', 'Lee', UTC))).toBe(false) // twins
    expect(sameChild(kid(1, 'Al', 'Lee', UTC), kid(2, 'Alex', 'Lee', UTC))).toBe(false) // too short to call
    expect(sameChild(kid(1, 'Ava', 'Smith', UTC), kid(2, 'Ava', 'Brown', UTC))).toBe(false)
    expect(sameChild(kid(1, 'Ava', 'Smith', '2016-03-04T00:00:00.000Z'), kid(2, 'Ava', 'Smyth', UTC))).toBe(false) // typo AND a day out
    expect(sameChild(kid(1, 'Sam', 'Lee', null), kid(2, 'Sam', 'Lee', null))).toBe(false)
  })
  it('“not the same child” (either side) is respected', () => {
    expect(sameChild(kid(1, 'Sam', 'Lee', UTC, { distinctFrom: [2] }), kid(2, 'Sam', 'Lee', UTC))).toBe(false)
    expect(sameChild(kid(1, 'Sam', 'Lee', UTC), kid(2, 'Sam', 'Lee', UTC, { distinctFrom: [1] }))).toBe(false)
  })
})

describe('Grouping and choosing the record to use', () => {
  it('groups chains of records (Sam / Samuel / SAMUEL) and leaves singles out', () => {
    const recs = [kid(1, 'Sam', 'Lee', UTC), kid(2, 'Samuel', 'Lee', MEL), kid(3, 'SAMUEL', 'LEE', UTC), kid(4, 'Ava', 'Ng', UTC), kid(5, 'Ava', 'Ng', '2015-01-01T00:00:00.000Z')]
    const g = duplicateGroups(recs)
    expect(g.map((x) => x.map((r) => r.id).sort())).toEqual([[1, 2, 3]])
  })
  it('primary: highest score, then most recently updated, then oldest', () => {
    const g = [{ ...kid(5, 'A', 'B', UTC), updatedAt: '2026-01-01' }, { ...kid(3, 'A', 'B', UTC), updatedAt: '2026-06-01' }, { ...kid(9, 'A', 'B', UTC), updatedAt: '2026-06-01' }]
    expect(pickPrimary(g).id).toBe(3)
    expect(pickPrimary(g, (r) => (r.id === 5 ? 1 : 0)).id).toBe(5)
  })
})
