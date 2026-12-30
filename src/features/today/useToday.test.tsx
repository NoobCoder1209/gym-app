import { act, fireEvent, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { applyRemote } from '../../sync/records'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'
import { resetDb } from '../../test/db'
import { nutrients, seedFood } from '../../test/seed'
import { scheduleRepo } from '../../db/schedule'
import { sessionsRepo } from '../../db/sessions'
import { useToday } from './useToday'

beforeEach(resetDb)
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function seedBreakfast() {
  const oats = await seedFood('Oats', nutrients(400))
  const meal = await mealsRepo.put({ name: 'Breakfast', items: [{ foodId: oats.id, grams: 100 }] })
  await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [meal.id] })
  return oats
}

describe('useToday', () => {
  it('rebuilds an empty day from defaults set up later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0))
    await dayLogsRepo.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0 })
    await seedBreakfast()

    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast']))
    expect((await dayLogsRepo.get('2026-12-30'))?.entries).toHaveLength(1)
  })

  it('keeps a day the owner emptied on purpose empty after remount', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0))
    await seedBreakfast()
    const first = renderHook(() => useToday())
    await waitFor(() => expect(first.result.current.log?.entries).toHaveLength(1))
    const id = first.result.current.log!.entries[0].id
    await act(() => first.result.current.actions.removeEntry(id))
    first.unmount()

    const again = renderHook(() => useToday())
    await waitFor(() => expect(again.result.current.log).toBeTruthy())
    expect(again.result.current.log?.entries).toEqual([])
    expect((await dayLogsRepo.get('2026-12-30'))?.entries).toEqual([])
  })

  it('applies an action fired during the midnight rollover to the new day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 23, 59))
    const oats = await seedBreakfast()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.date).toBe('2026-12-30'))

    vi.setSystemTime(new Date(2026, 11, 31, 0, 1))
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      fireEvent(document, new Event('visibilitychange'))
    })
    act(() => {
      pending = result.current.actions.addAdhoc(oats, 50)
    })
    await act(() => pending)

    await waitFor(() => expect(result.current.log?.date).toBe('2026-12-31'))
    expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast', 'Oats'])
    expect((await dayLogsRepo.get('2026-12-31'))?.entries).toHaveLength(2)
    expect((await dayLogsRepo.get('2026-12-30'))?.entries).toHaveLength(1)
  })

  it('switches day on window focus', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 23, 0))
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.date).toBe('2026-12-30'))
    vi.setSystemTime(new Date(2026, 11, 31, 8, 0))
    act(() => {
      fireEvent.focus(window)
    })
    await waitFor(() => expect(result.current.log?.date).toBe('2026-12-31'))
  })

  it('arms a timer for the next local midnight that switches the day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 23, 0, 0))
    const spy = vi.spyOn(window, 'setTimeout')
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.date).toBe('2026-12-30'))

    const call = spy.mock.calls.find(([, ms]) => ms === 60 * 60 * 1000 + 1000)
    expect(call).toBeDefined()
    vi.setSystemTime(new Date(2026, 11, 31, 0, 0, 1))
    act(() => {
      ;(call![0] as () => void)()
    })
    await waitFor(() => expect(result.current.log?.date).toBe('2026-12-31'))
  })
})

describe('useToday with sync', () => {
  it('reloads when a sync replaces today, and a tick lands on top of the pulled entries', async () => {
    await seedBreakfast()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast']))
    const local = result.current.log!
    const breakfast = local.entries[0]

    // Another device added a snack to today; this device pulls it.
    const snack = { id: 'snack', name: 'Snack', planned: false, ticked: false, items: [] }
    await act(async () => {
      await applyRemote([{ kind: 'dayLog', id: local.date, data: { ...local, entries: [breakfast, snack], touched: true }, updatedAt: Date.now() + 1000 }])
    })
    await waitFor(() => expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast', 'Snack']))

    await act(() => result.current.actions.toggle(breakfast.id))
    const stored = await dayLogsRepo.get(local.date)
    expect(stored?.entries.map((e) => [e.name, e.ticked])).toEqual([
      ['Breakfast', true],
      ['Snack', false],
    ])
  })

  it('applies an action to the stored day, not to a stale copy in memory', async () => {
    await seedBreakfast()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.entries).toHaveLength(1))
    const local = result.current.log!
    // A write the hook has not seen yet (no event): e.g. another tab.
    await db.dayLogs.put({ ...local, entries: [...local.entries, { id: 'x', name: 'Extra', planned: false, ticked: false, items: [] }] })
    await act(() => result.current.actions.toggle(local.entries[0].id))
    expect((await dayLogsRepo.get(local.date))?.entries.map((e) => e.name)).toEqual(['Breakfast', 'Extra'])
    expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast', 'Extra'])
  })
})

describe('useToday and the weekly schedule', () => {
  async function seedWeek() {
    const oats = await seedFood('Oats', nutrients(400))
    const breakfast = await mealsRepo.put({ name: 'Breakfast', items: [{ foodId: oats.id, grams: 100 }] })
    const soup = await mealsRepo.put({ name: 'Soup', items: [{ foodId: oats.id, grams: 50 }] })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [breakfast.id] })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('rest')), mealIds: [soup.id] })
    const back = await sessionsRepo.put({
      name: 'Back',
      exercises: Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, name: `Exercise ${i + 1}`, sets: 3, reps: 10 })),
    })
    await scheduleRepo.setDay(1, back.id) // Tuesday
    return { back, oats }
  }

  const on = (y: number, m: number, d: number) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(y, m - 1, d, 9, 0))
  }

  it('a Tuesday scheduled as Back opens as a training day with Back and the training meals', async () => {
    on(2026, 12, 29)
    await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log).not.toBeNull())
    expect(result.current.log?.dayType).toBe('training')
    expect(result.current.log?.session?.name).toBe('Back')
    expect(result.current.log?.session?.exercises).toHaveLength(6)
    expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast'])
  })

  it('a rest Wednesday opens as a rest day with no session', async () => {
    on(2026, 12, 30)
    await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log).not.toBeNull())
    expect(result.current.log?.dayType).toBe('rest')
    expect(result.current.log?.session).toBeUndefined()
    expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Soup'])
  })

  it('rebuilds an untouched today when a new schedule arrives from another device', async () => {
    on(2026, 12, 30)
    const { back } = await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.dayType).toBe('rest'))
    await act(async () => {
      await applyRemote([{ kind: 'schedule', id: 'week', data: { id: 'week', days: [null, null, back.id, null, null, null, null] }, updatedAt: Date.now() + 1000 }])
    })
    await waitFor(() => expect(result.current.log?.session?.name).toBe('Back'))
    expect(result.current.log?.dayType).toBe('training')
    expect((await dayLogsRepo.get('2026-12-30'))?.session?.sessionId).toBe(back.id)
  })

  it('does not rebuild a today the owner already changed', async () => {
    on(2026, 12, 30)
    const { back } = await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.dayType).toBe('rest'))
    await act(() => result.current.actions.toggle(result.current.log!.entries[0].id))
    const loads = vi.spyOn(dayLogsRepo, 'getOrCreate')
    await act(async () => {
      await applyRemote([{ kind: 'schedule', id: 'week', data: { id: 'week', days: [null, null, back.id, null, null, null, null] }, updatedAt: Date.now() + 1000 }])
    })
    // The reload ran (and finished) and still left the started day alone.
    await waitFor(() => expect(loads).toHaveBeenCalled())
    await act(() => loads.mock.results[0].value)
    expect(result.current.log?.dayType).toBe('rest')
    expect((await dayLogsRepo.get('2026-12-30'))?.session).toBeUndefined()
  })

  it('the refill of an empty untouched day keeps the session', async () => {
    on(2026, 12, 29)
    const { back } = await seedWeek()
    await dayLogsRepo.put({ date: '2026-12-29', dayType: 'training', entries: [], updatedAt: 0 })
    await db.dayLogs.update('2026-12-29', { updatedAt: 0 })
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.entries.map((e) => e.name)).toEqual(['Breakfast']))
    expect(result.current.log?.session?.sessionId).toBe(back.id)
  })

  it('an untouched today picks up a session edited on another device', async () => {
    on(2026, 12, 29)
    const { back } = await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.session?.name).toBe('Back'))
    await act(async () => {
      await applyRemote([{ kind: 'session', id: back.id, data: { ...back, name: 'Back day' }, updatedAt: back.updatedAt + 1000 }])
    })
    await waitFor(() => expect(result.current.log?.session?.name).toBe('Back day'))
    expect((await dayLogsRepo.get('2026-12-29'))?.session?.name).toBe('Back day')
  })

  it('a started today keeps its copy when the session is edited elsewhere', async () => {
    on(2026, 12, 29)
    const { back } = await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.session).toBeDefined())
    await act(() => result.current.actions.toggleExercise('e0'))
    await act(async () => {
      await applyRemote([{ kind: 'session', id: back.id, data: { ...back, name: 'Back day' }, updatedAt: back.updatedAt + 1000 }])
    })
    await waitFor(async () => expect((await dayLogsRepo.get('2026-12-29'))?.session?.exercises[0].done).toBe(true))
    expect(result.current.log?.session?.name).toBe('Back')
  })

  it('a remote exercise tick and a local meal tick both survive', async () => {
    on(2026, 12, 29)
    await seedWeek()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.session).toBeDefined())
    const local = result.current.log!
    const ticked = { ...local.session!, exercises: local.session!.exercises.map((e, i) => ({ ...e, done: i === 0 })) }
    // Another device ticked the first exercise; its copy is newer. No event yet (still in flight).
    await db.dayLogs.put({ ...local, session: ticked, touched: true, updatedAt: Date.now() + 1000 })
    await act(() => result.current.actions.toggle(local.entries[0].id))
    const stored = await dayLogsRepo.get(local.date)
    expect(stored?.entries[0].ticked).toBe(true)
    expect(stored?.session?.exercises[0].done).toBe(true)
  })
})

describe('useToday and the targets snapshot', () => {
  it('a targets-only remote change survives a toggle commit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0))
    await seedBreakfast()
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.entries).toHaveLength(1))
    const local = result.current.log!
    // Another device changed only the snapshot (no event yet: still in flight).
    await db.dayLogs.put({ ...local, targets: { ...local.targets!, kcal: 3000 }, touched: true, updatedAt: Date.now() + 1000 })
    await act(() => result.current.actions.toggle(local.entries[0].id))
    const stored = await dayLogsRepo.get(local.date)
    expect(stored?.entries[0].ticked).toBe(true)
    expect(stored?.targets?.kcal).toBe(3000)
  })

  it('an untouched today picks up targets edited since it was built', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0))
    const t = (await dayTypesRepo.get('training')).targets
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0, targets: { ...t, kcal: 1000 } })
    const { result } = renderHook(() => useToday())
    await waitFor(() => expect(result.current.log?.targets).toEqual(t))
    expect(await dayLogsRepo.get('2026-12-30')).toMatchObject({ updatedAt: 0, targets: t })
  })
})
