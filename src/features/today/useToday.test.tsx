import { act, fireEvent, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { applyRemote } from '../../sync/records'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'
import { resetDb } from '../../test/db'
import { nutrients, seedFood } from '../../test/seed'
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
