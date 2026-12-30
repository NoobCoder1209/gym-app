import { describe, expect, it } from 'vitest'
import { plannedFor, sessionDiffers, sessionFor, snapshotSession, weekdayIndex } from './training'
import type { TrainingSession, WeekSchedule } from './types'

const session = (id: string, name: string, extra: Partial<TrainingSession> = {}): TrainingSession => ({
  id,
  name,
  exercises: [
    { id: 'e1', name: 'Row', sets: 4, reps: 8 },
    { id: 'e2', name: 'Pulldown', sets: 3, reps: 10 },
  ],
  updatedAt: 1,
  ...extra,
})

const week = (days: (string | null)[], updatedAt = 5): WeekSchedule => ({ id: 'week', days, updatedAt })

describe('weekdayIndex', () => {
  it('is Monday-first', () => {
    expect(weekdayIndex('2026-12-28')).toBe(0) // Monday
    expect(weekdayIndex('2026-12-29')).toBe(1)
    expect(weekdayIndex('2027-01-03')).toBe(6) // Sunday
    expect(weekdayIndex('2027-01-04')).toBe(0)
  })

  it('is right around the turn of the year and the DST changes', () => {
    expect(weekdayIndex('2026-12-31')).toBe(3) // Thursday
    expect(weekdayIndex('2027-01-01')).toBe(4) // Friday
    expect(weekdayIndex('2026-03-28')).toBe(5) // Saturday before clocks go forward
    expect(weekdayIndex('2026-03-29')).toBe(6) // Sunday, clocks go forward in Europe
    expect(weekdayIndex('2026-03-30')).toBe(0)
    expect(weekdayIndex('2026-10-25')).toBe(6) // Sunday, clocks go back
    expect(weekdayIndex('2026-10-26')).toBe(0)
    expect(weekdayIndex('2028-02-29')).toBe(1) // leap day, Tuesday
  })

  it('throws on anything that is not YYYY-MM-DD', () => {
    expect(() => weekdayIndex('2026-1-5')).toThrow()
    expect(() => weekdayIndex('29/12/2026')).toThrow()
    expect(() => weekdayIndex('')).toThrow()
  })

  it('runs the tests in a time zone with daylight saving', () => {
    // Europe/Sofia: UTC+2 in winter, UTC+3 in summer.
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-120)
    expect(new Date(2026, 6, 15).getTimezoneOffset()).toBe(-180)
  })
})

describe('sessionFor and plannedFor', () => {
  const back = session('back', 'Back')
  const gone = session('gone', 'Gone', { deletedAt: 9 })
  const sessions = new Map([back, gone].map((s) => [s.id, s]))
  const schedule = week([null, 'back', 'gone', 'missing', null, null, null])

  it('finds the scheduled session', () => {
    expect(sessionFor(schedule, '2026-12-29', sessions)?.name).toBe('Back')
  })

  it('treats rest, a deleted session and a missing one as rest', () => {
    expect(sessionFor(schedule, '2026-12-28', sessions)).toBeNull()
    expect(sessionFor(schedule, '2026-12-30', sessions)).toBeNull()
    expect(sessionFor(schedule, '2026-12-31', sessions)).toBeNull()
    expect(plannedFor(schedule, '2026-12-30', sessions)).toEqual({ dayType: 'rest', session: null })
    expect(plannedFor(schedule, '2026-12-29', sessions)).toEqual({ dayType: 'training', session: back })
  })

  it('keeps today as a training day with no session while the week was never set', () => {
    expect(plannedFor(week(Array(7).fill(null), 0), '2026-12-30', sessions)).toEqual({ dayType: 'training', session: null })
  })
})

describe('snapshotSession', () => {
  it('copies the session with nothing done', () => {
    const s = session('back', 'Back')
    const snap = snapshotSession(s)
    expect(snap).toEqual({
      sessionId: 'back',
      name: 'Back',
      exercises: [
        { id: 'e1', name: 'Row', sets: 4, reps: 8, done: false },
        { id: 'e2', name: 'Pulldown', sets: 3, reps: 10, done: false },
      ],
    })
    s.exercises[0].sets = 9
    expect(snap.exercises[0].sets).toBe(4)
  })

  it('tells whether the session changed after the snapshot', () => {
    const s = session('back', 'Back')
    const snap = snapshotSession(s)
    expect(sessionDiffers(snap, s)).toBe(false)
    expect(sessionDiffers({ ...snap, exercises: snap.exercises.map((e, i) => ({ ...e, done: i === 0 })) }, s)).toBe(false)
    expect(sessionDiffers(snap, { ...s, exercises: [...s.exercises, { id: 'e3', name: 'Curl', sets: 3, reps: 12 }] })).toBe(true)
    expect(sessionDiffers(snap, { ...s, name: 'Back day' })).toBe(true)
  })
})

describe('weekdayIndex on impossible dates', () => {
  it('rejects dates that do not exist', () => {
    expect(() => weekdayIndex('2026-02-31')).toThrow()
    expect(() => weekdayIndex('2026-13-01')).toThrow()
    expect(() => weekdayIndex('2027-02-29')).toThrow()
    expect(() => weekdayIndex('2026-00-10')).toThrow()
    expect(weekdayIndex('2028-02-29')).toBe(1)
  })
})
