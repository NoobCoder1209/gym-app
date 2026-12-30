import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDb } from '../test/db'
import { nutrients, seedFood } from '../test/seed'
import { BackupError, exportAll, importAll, readBackup, restoreBackup } from './backup'
import { db } from './db'
import { dayLogsRepo } from './dayLogs'
import { dayTypesRepo } from './dayTypes'
import { foodsRepo } from './foods'
import { mealsRepo } from './meals'

beforeEach(resetDb)

type Snap = Awaited<ReturnType<typeof snapshot>>
function withoutStamps(s: Snap) {
  const strip = <T extends { updatedAt: number }>(rows: T[]) => rows.map(({ updatedAt: _u, ...rest }) => (void _u, rest))
  return { foods: strip(s.foods), meals: strip(s.meals), dayTypes: strip(s.dayTypes), dayLogs: strip(s.dayLogs) }
}

async function snapshot() {
  return {
    foods: await db.foods.orderBy('id').toArray(),
    meals: await db.meals.orderBy('id').toArray(),
    dayTypes: await db.dayTypes.orderBy('id').toArray(),
    dayLogs: await db.dayLogs.orderBy('date').toArray(),
  }
}

async function seed() {
  const rice = await seedFood('Rice', nutrients(130, 2.7, 28, 0.3, 0.4))
  const gone = await seedFood('Old food', nutrients(50))
  await foodsRepo.remove(gone.id)
  const meal = await mealsRepo.put({ name: 'Rice bowl', items: [{ foodId: rice.id, grams: 200 }] })
  await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [meal.id] })
  await dayTypesRepo.get('rest')
  // Not today: a restored today follows the day type's targets (tested on its own below).
  await dayLogsRepo.put({ date: '2026-12-29', dayType: 'training', entries: [], updatedAt: 0 })
}

describe('backup', () => {
  it('round-trips every table, including soft-deleted records', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-30T10:00:00Z'))
    await seed()
    const before = await snapshot()

    const blob = await exportAll()
    const json = JSON.parse(await blob.text())
    expect(json.version).toBe(2)
    expect(json.exportedAt).toBe('2026-12-30T10:00:00.000Z')
    expect(json.foods).toHaveLength(2)
    vi.useRealTimers()

    await resetDb()
    await seedFood('Something else', nutrients(1))
    await importAll(blob)
    // A restore stamps every record with the time of the restore (so it wins on every device).
    expect(withoutStamps(await snapshot())).toEqual(withoutStamps(before))
  })

  it('rejects a file that is not a backup and keeps the current data', async () => {
    await seed()
    const before = await snapshot()
    await expect(importAll(new Blob(['not json']))).rejects.toBeInstanceOf(BackupError)
    await expect(importAll(new Blob([JSON.stringify({ version: 2, foods: [] })]))).rejects.toBeInstanceOf(BackupError)
    await expect(
      importAll(new Blob([JSON.stringify({ version: 1, foods: [{ name: 'no id' }], meals: [], dayTypes: [], dayLogs: [] })])),
    ).rejects.toBeInstanceOf(BackupError)
    expect(await snapshot()).toEqual(before)
  })

  it('reads counts before restoring', async () => {
    await seed()
    const b = await readBackup(await exportAll())
    expect([b.foods.length, b.meals.length, b.dayTypes.length, b.dayLogs.length]).toEqual([2, 1, 2, 1])
  })
})

describe('backup validation', () => {
  const per100 = { kcal: 100, protein: 1, carbs: 1, fat: 1, fibre: 1 }
  const valid = () => ({
    version: 1,
    exportedAt: '2026-12-30T10:00:00.000Z',
    foods: [{ id: 'f1', name: 'Rice', per100: { ...per100 }, per: 'g', units: [{ label: 'cup', grams: 150 }], source: 'manual', updatedAt: 1 }],
    meals: [{ id: 'm1', name: 'Bowl', items: [{ foodId: 'f1', grams: 200 }], updatedAt: 1 }],
    dayTypes: [{ id: 'training', targets: { ...per100 }, mealIds: ['m1'], updatedAt: 1 }],
    dayLogs: [
      {
        date: '2026-12-30',
        dayType: 'training',
        updatedAt: 1,
        entries: [{ id: 'e1', name: 'Bowl', planned: true, ticked: false, items: [{ itemId: 'i1', foodId: 'f1', foodName: 'Rice', grams: 200, per100: { ...per100 } }] }],
      },
    ],
  })
  type B = ReturnType<typeof valid>
  const file = (b: unknown) => new Blob([JSON.stringify(b)])

  it('accepts a valid backup', async () => {
    await expect(readBackup(file(valid()))).resolves.toMatchObject({ version: 1 })
  })

  it('accepts a day with valid targets, and one with none', async () => {
    const b = valid()
    ;(b.dayLogs[0] as Record<string, unknown>).targets = { ...per100 }
    const read = await readBackup(file(b))
    expect(read.dayLogs[0].targets).toEqual(per100)
    await expect(readBackup(file(valid()))).resolves.toBeTruthy()
  })

  it('round-trips a day\'s targets', async () => {
    const b = valid()
    ;(b.dayLogs[0] as Record<string, unknown>).targets = { ...per100, kcal: 2450 }
    b.dayLogs[0].date = '2026-12-20' // a past day keeps its own snapshot
    await importAll(file(b))
    const blob = await exportAll()
    const json = JSON.parse(await blob.text())
    expect(json.dayLogs[0].targets).toEqual({ ...per100, kcal: 2450 })
  })

  it.each<[string, (b: B) => void]>([
    ['a negative nutrient', (b) => (b.foods[0].per100.fat = -1)],
    ['a nutrient that is not a number', (b) => ((b.foods[0].per100 as Record<string, unknown>).kcal = '100')],
    ['a missing nutrient', (b) => delete (b.foods[0].per100 as Partial<typeof per100>).fibre],
    ['a unit of 0 g', (b) => (b.foods[0].units[0].grams = 0)],
    ['an original name that is not text', (b) => ((b.foods[0] as Record<string, unknown>).nameOriginal = 5)],
    ['a barcode that is not text', (b) => ((b.foods[0] as Record<string, unknown>).barcode = 380)],
    ['a logged food name that is not text', (b) => ((b.dayLogs[0].entries[0].items[0] as Record<string, unknown>).foodName = 1)],
    ['a food without a name', (b) => delete (b.foods[0] as Partial<B['foods'][0]>).name],
    ['a meal item of 0 g', (b) => (b.meals[0].items[0].grams = 0)],
    ['an unknown day type', (b) => (b.dayTypes[0].id = 'cheat')],
    ['incomplete targets', (b) => delete (b.dayTypes[0].targets as Partial<typeof per100>).protein],
    ['a bad date', (b) => (b.dayLogs[0].date = '30/12/2026')],
    ['a bad day type on a day', (b) => (b.dayLogs[0].dayType = 'cheat')],
    ['entries that are not a list', (b) => ((b.dayLogs[0] as Record<string, unknown>).entries = {})],
    ['entry items that are not a list', (b) => ((b.dayLogs[0].entries[0] as Record<string, unknown>).items = 'x')],
    ['an item without itemId', (b) => delete (b.dayLogs[0].entries[0].items[0] as Partial<B['dayLogs'][0]['entries'][0]['items'][0]>).itemId],
    ['an item of 0 g', (b) => (b.dayLogs[0].entries[0].items[0].grams = 0)],
    ['an item with bad per100', (b) => (b.dayLogs[0].entries[0].items[0].per100.carbs = -2)],
    ['kcalManual that is not true', (b) => ((b.dayTypes[0] as Record<string, unknown>).kcalManual = 'yes')],
    ['entered that is not true', (b) => ((b.meals[0] as Record<string, unknown>).entered = false)],
    ['a mealId that is not text', (b) => ((b.foods[0] as Record<string, unknown>).mealId = 5)],
    ['negative day targets', (b) => ((b.dayLogs[0] as Record<string, unknown>).targets = { ...per100, kcal: -1 })],
    ['incomplete day targets', (b) => ((b.dayLogs[0] as Record<string, unknown>).targets = { kcal: 2000 })],
  ])('rejects %s and changes nothing', async (_label, mutate) => {
    await seed()
    const before = await snapshot()
    const b = valid()
    mutate(b)
    await expect(importAll(file(b))).rejects.toBeInstanceOf(BackupError)
    expect(await snapshot()).toEqual(before)
  })

  it('keeps the old data when writing the backup fails halfway', async () => {
    await seed()
    const before = await snapshot()
    const backup = await readBackup(file(valid()))
    vi.spyOn(db.meals, 'bulkPut').mockRejectedValueOnce(new Error('disk full'))
    await expect(restoreBackup(backup)).rejects.toThrow()
    vi.restoreAllMocks()
    expect(await snapshot()).toEqual(before)
  })
})

describe('restore and today\'s targets snapshot', () => {
  const t = (kcal: number) => ({ kcal, protein: 1, carbs: 1, fat: 1, fibre: 1 })
  const file = (dayLogs: unknown[]) =>
    new Blob([JSON.stringify({ version: 1, exportedAt: '2026-12-30T08:00:00.000Z', foods: [], meals: [], dayTypes: [{ id: 'training', targets: t(2600), mealIds: [], updatedAt: 1 }], dayLogs })])

  it('a restored touched today takes the restored day type\'s targets and a new stamp; yesterday keeps its own', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
    await importAll(
      file([
        { date: '2026-12-29', dayType: 'training', entries: [], updatedAt: 1, touched: true, targets: t(2000) },
        { date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 1, touched: true, targets: t(2000) },
      ]),
    )
    const restoredAt = Date.now()
    expect((await db.dayLogs.get('2026-12-29'))?.targets?.kcal).toBe(2000)
    const today = await db.dayLogs.get('2026-12-30')
    expect(today?.targets?.kcal).toBe(2600)
    expect(today?.updatedAt).toBeGreaterThan(restoredAt)
    vi.useRealTimers()
  })

  it('a restored untouched today follows and keeps its restored stamp', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
    await importAll(file([{ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0, targets: t(2000) }]))
    const today = await db.dayLogs.get('2026-12-30')
    expect(today).toMatchObject({ targets: t(2600), updatedAt: Date.now() })
    expect(today?.touched).toBeUndefined()
    vi.useRealTimers()
  })
})

describe('backup of typed-totals meals and hand-set kcal', () => {
  it('keeps entered, mealId and kcalManual through a round-trip', async () => {
    const meal = await mealsRepo.put({ name: 'Burger', items: [], entered: true })
    const food = await seedFood('Burger', nutrients(725), { mealId: meal.id, units: [{ label: 'portion', grams: 100 }] })
    await mealsRepo.put({ ...meal, items: [{ foodId: food.id, grams: 100 }] })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('rest')), kcalManual: true })
    const blob = await exportAll()
    await resetDb()
    await importAll(blob)
    expect((await mealsRepo.get(meal.id))?.entered).toBe(true)
    expect((await foodsRepo.get(food.id))?.mealId).toBe(meal.id)
    expect((await dayTypesRepo.get('rest')).kcalManual).toBe(true)
  })
})

describe('restore while signed in', () => {
  it('makes the backup the truth on the server too', async () => {
    const { FakeServer } = await import('../test/fakeServer')
    const { createSyncEngine } = await import('../sync/engine')
    const server = new FakeServer()
    const engine = createSyncEngine({ db, remote: () => server.remote(), status: () => 'signed_in' })

    // The backup has Rice (old) and today's log. The server has a newer Rice, a food only it knows, and an old day.
    const rice = await seedFood('Rice', nutrients(130))
    await dayLogsRepo.put({ date: '2026-12-30', dayType: 'rest', entries: [], updatedAt: 0 })
    const backup = await readBackup(await exportAll())
    const serverOnly = { ...rice, id: 'server-only', name: 'Server food', updatedAt: 9_000_000_000_000 }
    server.seed({ kind: 'food', id: rice.id, data: { ...rice, name: 'Rice on server' }, updatedAt: rice.updatedAt + 1000 })
    server.seed({ kind: 'food', id: 'server-only', data: serverOnly, updatedAt: serverOnly.updatedAt })
    server.seed({ kind: 'dayLog', id: '2026-12-01', data: { date: '2026-12-01', dayType: 'rest', entries: [], updatedAt: 5 }, updatedAt: 5 })

    await restoreBackup(backup, { serverRecords: () => server.remote().listAll() })
    expect(await engine.syncNow()).toMatchObject({ status: 'ok' })
    expect(await engine.syncNow()).toMatchObject({ status: 'ok' })

    expect((await foodsRepo.get(rice.id))?.name).toBe('Rice')
    expect((server.get('food', rice.id)!.data as { name: string }).name).toBe('Rice')
    expect((await foodsRepo.get('server-only'))?.deletedAt).toEqual(expect.any(Number))
    expect((server.get('food', 'server-only')!.data as { deletedAt?: number }).deletedAt).toEqual(expect.any(Number))
    expect((await db.dayLogs.get('2026-12-01'))?.deletedAt).toEqual(expect.any(Number))
    expect((server.get('dayLog', '2026-12-01')!.data as { deletedAt?: number }).deletedAt).toEqual(expect.any(Number))
  })

  it('stamps every restored record with now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(5_000_000)
    await seedFood('Rice', nutrients(130))
    const backup = await readBackup(await exportAll())
    vi.setSystemTime(6_000_000)
    await restoreBackup(backup)
    expect((await foodsRepo.all())[0].updatedAt).toBe(6_000_000)
    vi.useRealTimers()
  })

  it('refuses to restore while signed in but offline, and changes nothing', async () => {
    const { RemoteError } = await import('../sync/remote')
    await seed()
    const before = await snapshot()
    const backup = await readBackup(await exportAll())
    await expect(
      restoreBackup(backup, { serverRecords: async () => Promise.reject(new RemoteError('offline', 'Failed to fetch')) }),
    ).rejects.toThrow('Connect to the internet to restore while signed in.')
    expect(await snapshot()).toEqual(before)
  })

  it('accepts a deleted day log in a backup', async () => {
    await dayLogsRepo.put({ date: '2026-12-01', dayType: 'rest', entries: [], updatedAt: 0, deletedAt: 5 })
    await expect(readBackup(await exportAll())).resolves.toMatchObject({ dayLogs: [{ deletedAt: 5 }] })
  })
})

describe('backup version 2: sessions and the schedule', () => {
  const session = (id: string, name: string) => ({ id, name, exercises: [{ id: 'e1', name: 'Row', sets: 3, reps: 10 }] })

  it('round-trips sessions and the schedule', async () => {
    const { sessionsRepo } = await import('./sessions')
    const { scheduleRepo } = await import('./schedule')
    const back = await sessionsRepo.put(session('s1', 'Back'))
    await scheduleRepo.setDay(1, back.id)
    const blob = await exportAll()
    const json = JSON.parse(await blob.text())
    expect(json.sessions).toHaveLength(1)
    expect(json.schedule.days[1]).toBe(back.id)
    await resetDb()
    await importAll(blob)
    expect((await sessionsRepo.get(back.id))?.name).toBe('Back')
    expect((await scheduleRepo.get()).days[1]).toBe(back.id)
  })

  it('a version 1 file leaves sessions and the schedule as they are', async () => {
    const { sessionsRepo } = await import('./sessions')
    const { scheduleRepo } = await import('./schedule')
    await seedFood('Rice', nutrients(130))
    const v1 = JSON.parse(await (await exportAll()).text())
    v1.version = 1
    delete v1.sessions
    delete v1.schedule
    const back = await sessionsRepo.put(session('s1', 'Back'))
    await scheduleRepo.setDay(1, back.id)
    await importAll(new Blob([JSON.stringify(v1)]))
    expect((await foodsRepo.all()).map((f) => f.name)).toEqual(['Rice'])
    expect((await sessionsRepo.get(back.id))?.name).toBe('Back')
    expect((await scheduleRepo.get()).days[1]).toBe(back.id)
  })

  it('rejects a broken session in a version 2 file', async () => {
    const v2 = JSON.parse(await (await exportAll()).text())
    v2.sessions = [{ id: 's1', name: 'Back', exercises: [{ id: 'e1', name: 'Row', sets: 0, reps: 10 }], updatedAt: 1 }]
    await expect(importAll(new Blob([JSON.stringify(v2)]))).rejects.toBeInstanceOf(BackupError)
  })

  it('a signed-in restore deletes the server session the backup lacks and overwrites the schedule', async () => {
    const { FakeServer } = await import('../test/fakeServer')
    const { createSyncEngine } = await import('../sync/engine')
    const { sessionsRepo } = await import('./sessions')
    const { scheduleRepo } = await import('./schedule')
    const server = new FakeServer()
    const engine = createSyncEngine({ db, remote: () => server.remote(), status: () => 'signed_in' })

    const legs = await sessionsRepo.put(session('legs', 'Legs'))
    await scheduleRepo.setDay(0, legs.id)
    const backup = await readBackup(await exportAll())
    server.seed({ kind: 'session', id: 'arms', data: { ...session('arms', 'Arms'), updatedAt: 9_000_000_000_000 }, updatedAt: 9_000_000_000_000 })
    server.seed({ kind: 'schedule', id: 'week', data: { id: 'week', days: ['arms', null, null, null, null, null, null], updatedAt: 9_000_000_000_000 }, updatedAt: 9_000_000_000_000 })

    await restoreBackup(backup, { serverRecords: () => server.remote().listAll() })
    await engine.syncNow()
    await engine.syncNow()

    expect((await sessionsRepo.get('arms'))?.deletedAt).toEqual(expect.any(Number))
    expect((server.get('session', 'arms')!.data as { deletedAt?: number }).deletedAt).toEqual(expect.any(Number))
    expect((await scheduleRepo.get()).days[0]).toBe(legs.id)
    expect((server.get('schedule', 'week')!.data as { days: (string | null)[] }).days[0]).toBe(legs.id)
  })
})
