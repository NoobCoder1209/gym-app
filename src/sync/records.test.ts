import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayLog, Food } from '../core/types'
import { db } from '../db/db'
import { resetDb } from '../test/db'
import { onRemoteChanges } from './events'
import { applyRemote, localRecords, type SyncRecord } from './records'
import { onLocalChange } from './signal'

beforeEach(resetDb)

const food = (id: string, name: string, updatedAt: number, extra: Partial<Food> = {}): Food => ({
  id,
  name,
  per100: { kcal: 100, protein: 1, carbs: 1, fat: 1, fibre: 1 },
  per: 'g',
  units: [],
  source: 'manual',
  updatedAt,
  ...extra,
})

const log = (date: string, updatedAt: number, entryNames: string[] = []): DayLog => ({
  date,
  dayType: 'training',
  updatedAt,
  entries: entryNames.map((name) => ({ id: name, name, planned: false, ticked: false, items: [] })),
})

const rec = (data: Food | DayLog): SyncRecord =>
  'date' in data
    ? { kind: 'dayLog', id: data.date, data, updatedAt: data.updatedAt }
    : { kind: 'food', id: data.id, data, updatedAt: data.updatedAt }

describe('localRecords', () => {
  it('returns every record, soft-deleted ones included, with day logs keyed by date', async () => {
    await db.foods.bulkPut([food('f1', 'Rice', 10), food('f2', 'Old', 20, { deletedAt: 20 })])
    await db.dayLogs.put(log('2026-12-30', 30))
    await db.dayTypes.put({ id: 'rest', targets: { kcal: 2150, protein: 160, carbs: 205, fat: 70, fibre: 30 }, mealIds: [], updatedAt: 40 })
    const recs = await localRecords()
    expect(recs.map((r) => `${r.kind}:${r.id}@${r.updatedAt}`).sort()).toEqual([
      'dayLog:2026-12-30@30',
      'dayType:rest@40',
      'food:f1@10',
      'food:f2@20',
    ])
  })
})

describe('applyRemote', () => {
  it('writes a newer remote copy and skips an older one', async () => {
    await db.foods.bulkPut([food('f1', 'Local rice', 10), food('f2', 'Local oats', 50)])
    const written = await applyRemote([rec(food('f1', 'Remote rice', 20)), rec(food('f2', 'Remote oats', 40)), rec(food('f3', 'New', 5))])
    expect(written).toBe(2)
    expect((await db.foods.get('f1'))?.name).toBe('Remote rice')
    expect((await db.foods.get('f2'))?.name).toBe('Local oats')
    expect((await db.foods.get('f3'))?.name).toBe('New')
  })

  it('on a tie keeps the local copy when equal, and takes the remote copy when it differs', async () => {
    await db.foods.bulkPut([food('f1', 'Same', 10), food('f2', 'Local', 10)])
    expect(await applyRemote([rec(food('f1', 'Same', 10)), rec(food('f2', 'Server', 10))])).toBe(1)
    expect((await db.foods.get('f2'))?.name).toBe('Server')
  })

  it('treats the same data with keys in another order (as jsonb returns it) as equal', async () => {
    const f = food('f1', 'Rice', 10)
    await db.foods.put(f)
    const reordered = Object.fromEntries(Object.entries(f).reverse())
    expect(await applyRemote([{ kind: 'food', id: 'f1', data: reordered, updatedAt: 10 }])).toBe(0)
  })

  it('marks what it wrote as synced, so it is not pushed back', async () => {
    await db.foods.put(food('f2', 'Local', 50))
    await applyRemote([rec(food('f1', 'Remote', 20)), rec(food('f2', 'Older remote', 40))])
    expect((await db.syncMeta.get('food:f1'))?.updatedAt).toBe(20)
    expect(await db.syncMeta.get('food:f2')).toBeUndefined()
  })

  it('a remote day log always beats an untouched local one (updatedAt 0)', async () => {
    await db.dayLogs.put(log('2026-12-30', 0))
    await applyRemote([rec(log('2026-12-30', 1, ['Breakfast']))])
    expect((await db.dayLogs.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['Breakfast'])
  })

  it('does not replace a newer local day log', async () => {
    await db.dayLogs.put(log('2026-12-30', 100, ['Local']))
    await applyRemote([rec(log('2026-12-30', 50, ['Remote']))])
    expect((await db.dayLogs.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['Local'])
  })

  it('skips a remote record that would break the app', async () => {
    const bad = { kind: 'food', id: 'f9', data: { id: 'f9', name: 'Broken' }, updatedAt: 5 } as SyncRecord
    expect(await applyRemote([bad, rec(food('f1', 'Fine', 5))])).toBe(1)
    expect(await db.foods.get('f9')).toBeUndefined()
  })

  it('keeps the key and updatedAt from the record, not from inside the data', async () => {
    await applyRemote([{ kind: 'food', id: 'f1', data: { ...food('other', 'Rice', 1) }, updatedAt: 7 }])
    const f = await db.foods.get('f1')
    expect([f?.id, f?.updatedAt]).toEqual(['f1', 7])
    expect(await db.foods.get('other')).toBeUndefined()
  })

  it('tells the app which records changed', async () => {
    const seen: string[][] = []
    const stop = onRemoteChanges((keys) => seen.push(keys))
    await applyRemote([rec(food('f1', 'Rice', 5)), rec(log('2026-12-30', 3, ['A']))])
    await applyRemote([rec(food('f1', 'Rice', 5))])
    stop()
    expect(seen).toEqual([['food:f1', 'dayLog:2026-12-30']])
  })
})

describe('applyRemote and today\'s targets snapshot', () => {
  const t = (kcal: number) => ({ kcal, protein: 1, carbs: 1, fat: 1, fibre: 1 })
  const dayType = (kcal: number, updatedAt = 50): SyncRecord => ({
    kind: 'dayType',
    id: 'training',
    data: { id: 'training', targets: t(kcal), mealIds: [], updatedAt },
    updatedAt,
  })
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
  })
  afterEach(() => vi.useRealTimers())

  it('a synced day type moves a touched today\'s targets, stamps it so it syncs back, and leaves yesterday alone', async () => {
    await db.dayLogs.bulkPut([
      { date: '2026-12-29', dayType: 'training', entries: [], updatedAt: 5, touched: true, targets: t(2000) },
      { date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 5, touched: true, targets: t(2000) },
    ])
    const pushes = vi.fn()
    const off = onLocalChange(pushes)
    await applyRemote([dayType(2600)])
    off()
    const today = await db.dayLogs.get('2026-12-30')
    expect(today?.targets?.kcal).toBe(2600)
    expect(today?.updatedAt).toBeGreaterThan(5)
    expect((await db.dayLogs.get('2026-12-29'))?.targets?.kcal).toBe(2000)
    // The restamped day is a local change: the next push sends it.
    expect(pushes).toHaveBeenCalled()
  })

  it('an untouched today follows too, keeping updatedAt 0', async () => {
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0, targets: t(2000) })
    await applyRemote([dayType(2600)])
    expect(await db.dayLogs.get('2026-12-30')).toMatchObject({ updatedAt: 0, targets: t(2600) })
    expect((await db.dayLogs.get('2026-12-30'))?.touched).toBeUndefined()
  })

  it('a day type that loses to the local copy changes nothing', async () => {
    await db.dayTypes.put({ id: 'training', targets: t(2450), mealIds: [], updatedAt: 99 })
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 5, touched: true, targets: t(2450) })
    await applyRemote([dayType(2600, 50)])
    expect(await db.dayLogs.get('2026-12-30')).toMatchObject({ updatedAt: 5, targets: t(2450) })
  })

  it('follows after the same batch wrote today\'s log', async () => {
    const log = { date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 40, touched: true, targets: t(2000) }
    await applyRemote([dayType(2600), { kind: 'dayLog', id: '2026-12-30', data: log, updatedAt: 40 }])
    expect((await db.dayLogs.get('2026-12-30'))?.targets?.kcal).toBe(2600)
  })
})
