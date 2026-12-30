import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDb } from '../test/db'
import { db } from './db'
import { scheduleRepo } from './schedule'
import { sessionsRepo } from './sessions'
import { isValidRecord } from './validate'

beforeEach(resetDb)
afterEach(() => vi.useRealTimers())

const ex = (id: string, name: string, sets = 3, reps = 10) => ({ id, name, sets, reps })

describe('sessionsRepo', () => {
  it('round-trips a session and lists live ones', async () => {
    const back = await sessionsRepo.put({ name: 'Back', exercises: [ex('e1', 'Row'), ex('e2', 'Pulldown', 4, 8)] })
    expect(back.id).toMatch(/[0-9a-f-]{36}/)
    expect(await sessionsRepo.get(back.id)).toEqual(back)
    expect(await sessionsRepo.all()).toEqual([back])
  })

  it('bumps updatedAt past the stored copy on every write', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const s = await sessionsRepo.put({ name: 'Back', exercises: [] })
    await db.sessions.update(s.id, { updatedAt: 50_000 })
    expect((await sessionsRepo.put({ ...s, name: 'Back day' })).updatedAt).toBe(50_001)
  })

  it('remove soft-deletes and leaves the schedule alone', async () => {
    const chest = await sessionsRepo.put({ name: 'Chest', exercises: [] })
    await scheduleRepo.setDay(0, chest.id)
    await sessionsRepo.remove(chest.id)
    expect(await sessionsRepo.all()).toEqual([])
    expect((await sessionsRepo.get(chest.id))?.deletedAt).toEqual(expect.any(Number))
    expect((await scheduleRepo.get()).days[0]).toBe(chest.id)
  })
})

describe('scheduleRepo', () => {
  it('seeds an all-rest week that was never set (updatedAt 0)', async () => {
    expect(await scheduleRepo.get()).toEqual({ id: 'week', days: [null, null, null, null, null, null, null], updatedAt: 0 })
  })

  it('sets one day, and checks the index', async () => {
    const week = await scheduleRepo.setDay(2, 'legs')
    expect(week.days).toEqual([null, null, 'legs', null, null, null, null])
    expect(week.updatedAt).toBeGreaterThan(0)
    await expect(scheduleRepo.setDay(7, 'legs')).rejects.toThrow()
    await expect(scheduleRepo.setDay(-1, null)).rejects.toThrow()
    await expect(scheduleRepo.setDay(1.5, null)).rejects.toThrow()
  })

  it('swaps exactly two days', async () => {
    await scheduleRepo.setDay(0, 'chest')
    await scheduleRepo.setDay(3, 'legs')
    await scheduleRepo.setDay(1, 'back')
    const week = await scheduleRepo.swap(0, 3)
    expect(week.days).toEqual(['legs', 'back', null, 'chest', null, null, null])
    expect((await scheduleRepo.get()).days).toEqual(week.days)
    await expect(scheduleRepo.swap(0, 9)).rejects.toThrow()
  })
})

describe('validation of training records', () => {
  const session = (exercises: unknown[]) => ({ id: 's1', name: 'Back', exercises, updatedAt: 1 })

  it('accepts a valid session and schedule', () => {
    expect(isValidRecord('session', session([ex('e1', 'Row')]))).toBe(true)
    expect(isValidRecord('schedule', { id: 'week', days: [null, 's1', null, null, null, null, null], updatedAt: 1 })).toBe(true)
  })

  it('rejects sets or reps that are not positive whole numbers', () => {
    expect(isValidRecord('session', session([ex('e1', 'Row', 0, 10)]))).toBe(false)
    expect(isValidRecord('session', session([ex('e1', 'Row', 3, 0)]))).toBe(false)
    expect(isValidRecord('session', session([ex('e1', 'Row', 2.5, 10)]))).toBe(false)
    expect(isValidRecord('session', session([{ name: 'No id', sets: 3, reps: 10 }]))).toBe(false)
  })

  it('rejects a week that is not 7 days of null or text', () => {
    expect(isValidRecord('schedule', { id: 'week', days: [null, null, null], updatedAt: 1 })).toBe(false)
    expect(isValidRecord('schedule', { id: 'week', days: [null, null, null, null, null, null, 5], updatedAt: 1 })).toBe(false)
    expect(isValidRecord('schedule', { id: 'other', days: Array(7).fill(null), updatedAt: 1 })).toBe(false)
  })

  it('checks a day log session snapshot', () => {
    const day = (session: unknown) => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 1, session })
    expect(isValidRecord('dayLog', day({ sessionId: 's1', name: 'Back', exercises: [{ ...ex('e1', 'Row'), done: true }] }))).toBe(true)
    expect(isValidRecord('dayLog', day({ sessionId: 's1', name: 'Back', exercises: [ex('e1', 'Row')] }))).toBe(false)
    expect(isValidRecord('dayLog', day({ name: 'Back', exercises: [] }))).toBe(false)
  })
})

describe('duplicate exercise ids', () => {
  it('are rejected in a session and in a day snapshot', () => {
    const twice = [ex('e1', 'Row'), ex('e1', 'Pulldown')]
    expect(isValidRecord('session', { id: 's1', name: 'Back', exercises: twice, updatedAt: 1 })).toBe(false)
    expect(
      isValidRecord('dayLog', {
        date: '2026-12-30',
        dayType: 'training',
        entries: [],
        updatedAt: 1,
        session: { sessionId: 's1', name: 'Back', exercises: twice.map((e) => ({ ...e, done: false })) },
      }),
    ).toBe(false)
  })
})
