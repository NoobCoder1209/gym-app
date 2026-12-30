import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayLog, DayType, Food, Meal } from '../core/types'
import { db as appDb, GymDb } from '../db/db'
import { dayLogsRepo } from '../db/dayLogs'
import { DEFAULT_TARGETS, dayTypesRepo } from '../db/dayTypes'
import { FakeServer } from '../test/fakeServer'
import type { SessionStatus } from './auth'
import { clearSyncState, createSyncEngine } from './engine'
import { keyOf } from './records'
import { RemoteError } from './remote'

let n = 0
const dbs: GymDb[] = []
function device(): GymDb {
  const d = new GymDb(`device-${++n}-${Math.random()}`)
  dbs.push(d)
  return d
}

afterEach(async () => {
  for (const d of dbs.splice(0)) await d.delete()
})

beforeEach(async () => {
  await Promise.all(appDb.tables.map((t) => t.clear()))
})

const food = (id: string, name: string, updatedAt: number): Food => ({
  id,
  name,
  per100: { kcal: 100, protein: 1, carbs: 1, fat: 1, fibre: 1 },
  per: 'g',
  units: [],
  source: 'manual',
  updatedAt,
})
const meal = (id: string, name: string, updatedAt: number): Meal => ({ id, name, items: [], updatedAt })
const dayType = (id: 'training' | 'rest', kcal: number, updatedAt: number): DayType => ({
  id,
  targets: { ...DEFAULT_TARGETS[id], kcal },
  mealIds: [],
  updatedAt,
})
const log = (date: string, updatedAt: number, names: string[] = []): DayLog => ({
  date,
  dayType: 'training',
  updatedAt,
  entries: names.map((name) => ({ id: name, name, planned: false, ticked: false, items: [] })),
})

function engine(local: GymDb, server: FakeServer | null, status: SessionStatus = 'signed_in', onExpired = vi.fn()) {
  return createSyncEngine({ db: local, remote: () => server?.remote() ?? null, status: () => status, onExpired })
}

describe('syncNow', () => {
  it('first login with local data and an empty server uploads everything and changes nothing locally', async () => {
    const local = device()
    await local.foods.bulkPut([food('f1', 'Rice', 10), { ...food('f2', 'Old', 20), deletedAt: 20 }])
    await local.meals.put(meal('m1', 'Bowl', 30))
    await local.dayTypes.put(dayType('training', 2600, 40))
    await local.dayLogs.put(log('2026-12-29', 50, ['Breakfast']))
    const before = JSON.stringify([await local.foods.toArray(), await local.meals.toArray(), await local.dayTypes.toArray(), await local.dayLogs.toArray()])
    const server = new FakeServer()

    const r = await engine(local, server).syncNow()
    expect(r).toEqual({ status: 'ok', pushed: 5, pulled: 0 })
    expect([...server.rows.keys()].sort()).toEqual(['dayLog:2026-12-29', 'dayType:training', 'food:f1', 'food:f2', 'meal:m1'])
    const after = JSON.stringify([await local.foods.toArray(), await local.meals.toArray(), await local.dayTypes.toArray(), await local.dayLogs.toArray()])
    expect(after).toBe(before)
    expect(await local.syncState.get('lastSyncedAt')).toBeDefined()
  })

  it('a new phone pulls the server copy over what the app creates on first open', async () => {
    // The app database, written by the real code paths the app runs on first open.
    const phone = appDb
    await dayTypesRepo.get('training')
    await dayTypesRepo.get('rest')
    await dayLogsRepo.getOrCreate('2026-12-30', async () => log('2026-12-30', 999))
    const server = new FakeServer()
    server.seed({ kind: 'dayType', id: 'training', data: dayType('training', 2700, 100), updatedAt: 100 })
    server.seed({ kind: 'dayType', id: 'rest', data: dayType('rest', 2000, 100), updatedAt: 100 })
    server.seed({ kind: 'dayLog', id: '2026-12-30', data: log('2026-12-30', 200, ['Oats']), updatedAt: 200 })
    server.seed({ kind: 'food', id: 'f1', data: food('f1', 'Rice', 50), updatedAt: 50 })

    const r = await engine(phone, server).syncNow()
    expect(r).toMatchObject({ status: 'ok', pulled: 4, pushed: 0 })
    expect((await phone.dayTypes.get('training'))?.targets.kcal).toBe(2700)
    expect((await phone.dayLogs.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['Oats'])
    expect((await phone.foods.get('f1'))?.name).toBe('Rice')
    // The server's copies survive.
    expect(server.get('dayLog', '2026-12-30')?.updatedAt).toBe(200)
    expect(server.get('dayType', 'training')?.updatedAt).toBe(100)
    expect(await phone.syncState.get('pullCursor')).toBeDefined()
  })

  it('two devices editing one meal offline end with the later edit on both', async () => {
    const a = device()
    const b = device()
    const server = new FakeServer()
    await a.meals.put(meal('m1', 'Bowl', 10))
    await engine(a, server).syncNow()
    await engine(b, server).syncNow()
    expect((await b.meals.get('m1'))?.name).toBe('Bowl')

    await a.meals.put(meal('m1', 'Bowl from A', 100)) // t1
    await b.meals.put(meal('m1', 'Bowl from B', 200)) // t2 > t1
    await engine(a, server).syncNow()
    await engine(b, server).syncNow()
    await engine(a, server).syncNow()
    expect((await a.meals.get('m1'))?.name).toBe('Bowl from B')
    expect((await b.meals.get('m1'))?.name).toBe('Bowl from B')
    expect(server.get('meal', 'm1')?.updatedAt).toBe(200)

    // Another round does not bring A's earlier edit back.
    await engine(b, server).syncNow()
    await engine(a, server).syncNow()
    expect((await a.meals.get('m1'))?.name).toBe('Bowl from B')
    expect((await b.meals.get('m1'))?.name).toBe('Bowl from B')
  })

  it('keeps the batches that were pushed when a later batch fails, and pushes only the rest next time', async () => {
    const local = device()
    await local.foods.bulkPut(Array.from({ length: 250 }, (_, i) => food(`f${String(i).padStart(3, '0')}`, 'Food', 10 + i)))
    const server = new FakeServer()
    server.failPush = { call: 2, error: new TypeError('Failed to fetch') }
    expect(await engine(local, server).syncNow()).toEqual({ status: 'offline' })
    expect(server.pushes[0]).toHaveLength(200)
    expect(await local.syncMeta.count()).toBe(200)

    server.failPush = undefined
    expect(await engine(local, server).syncNow()).toMatchObject({ status: 'ok', pushed: 50 })
    expect(server.pushes[2]).toHaveLength(50)
    expect(server.rows.size).toBe(250)
  })

  it('keeps the pull cursor at the last applied page when a later page fails', async () => {
    const local = device()
    const server = new FakeServer()
    for (let i = 0; i < 1200; i++) server.seed({ kind: 'food', id: `f${String(i).padStart(4, '0')}`, data: food(`f${String(i).padStart(4, '0')}`, 'Food', 5), updatedAt: 5 })
    server.failPull = { call: 2, error: new TypeError('Failed to fetch') }
    expect(await engine(local, server).syncNow()).toEqual({ status: 'offline' })
    expect(await local.foods.count()).toBe(500)
    const cursor = (await local.syncState.get('pullCursor'))?.value
    expect(cursor).toBe(server.get('food', 'f0499')?.serverUpdatedAt)

    server.failPull = undefined
    expect(await engine(local, server).syncNow()).toMatchObject({ status: 'ok' })
    expect(await local.foods.count()).toBe(1200)
  })

  it('pages through more than 500 rows that share one server time', async () => {
    const local = device()
    const server = new FakeServer()
    const at = server.tick()
    for (let i = 0; i < 1100; i++) server.seed({ kind: 'food', id: `f${String(i).padStart(4, '0')}`, data: food(`f${String(i).padStart(4, '0')}`, 'Food', 5), updatedAt: 5 }, at)
    expect(await engine(local, server).syncNow()).toMatchObject({ status: 'ok', pulled: 1100 })
    expect(await local.foods.count()).toBe(1100)
    expect(server.pulls).toBe(3)
  })

  it('picks up a row that changed between two pages', async () => {
    const local = device()
    const server = new FakeServer()
    const at = server.tick()
    for (let i = 0; i < 600; i++) server.seed({ kind: 'food', id: `f${String(i).padStart(4, '0')}`, data: food(`f${String(i).padStart(4, '0')}`, 'Food', 5), updatedAt: 5 }, at)
    server.afterPull = (call) => {
      // Another device edits a row from page 2 and one from page 1 while this device pages.
      if (call === 1) {
        server.seed({ kind: 'food', id: 'f0550', data: food('f0550', 'Edited on page 2', 9), updatedAt: 9 })
        server.seed({ kind: 'food', id: 'f0010', data: food('f0010', 'Edited on page 1', 9), updatedAt: 9 })
      }
    }
    await engine(local, server).syncNow()
    expect(await local.foods.count()).toBe(600)
    expect((await local.foods.get('f0550'))?.name).toBe('Edited on page 2')
    expect((await local.foods.get('f0010'))?.name).toBe('Edited on page 1')
  })

  it('pulls again from 5 minutes before the cursor, so a late commit is not missed', async () => {
    const local = device()
    const server = new FakeServer()
    server.seed({ kind: 'food', id: 'f1', data: food('f1', 'Rice', 5), updatedAt: 5 })
    await engine(local, server).syncNow()
    // A transaction that started earlier commits now, with a server time before the cursor.
    server.seed({ kind: 'food', id: 'f2', data: food('f2', 'Late', 6), updatedAt: 6 }, server.clock - 60_000_000)
    await engine(local, server).syncNow()
    expect((await local.foods.get('f2'))?.name).toBe('Late')
  })

  it('pushes again an edit made while its push was in flight', async () => {
    const local = device()
    const server = new FakeServer()
    await local.foods.put(food('f1', 'Rice', 10))
    let release!: () => void
    server.pushGate = new Promise((r) => (release = r))
    const eng = engine(local, server)
    const first = eng.syncNow()
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1))
    await local.foods.put(food('f1', 'Rice, edited', 20))
    release()
    await first
    expect((await local.syncMeta.get(keyOf('food', 'f1')))?.updatedAt).toBe(10)

    server.pushGate = undefined
    await eng.syncNow()
    expect(server.get('food', 'f1')?.updatedAt).toBe(20)
  })

  it('runs one sync at a time', async () => {
    const local = device()
    const server = new FakeServer()
    const eng = engine(local, server)
    const [x, y] = await Promise.all([eng.syncNow(), eng.syncNow()])
    expect(x).toBe(y)
    expect(server.pulls).toBe(1)
  })

  it('does not push records the owner never touched (updatedAt 0)', async () => {
    const local = device()
    await local.dayTypes.put(dayType('training', 2450, 0))
    const server = new FakeServer()
    expect(await engine(local, server).syncNow()).toMatchObject({ status: 'ok', pushed: 0 })
    expect(server.rows.size).toBe(0)
  })

  it('reports why it could not sync', async () => {
    const local = device()
    expect(await engine(local, null).syncNow()).toEqual({ status: 'off' })
    expect(await engine(local, new FakeServer(), 'signed_out').syncNow()).toEqual({ status: 'signed_out' })
    expect(await engine(local, new FakeServer(), 'expired').syncNow()).toEqual({ status: 'expired' })

    const offline = new FakeServer()
    offline.failPull = { call: 1, error: new TypeError('Failed to fetch') }
    expect(await engine(local, offline).syncNow()).toEqual({ status: 'offline' })

    const expired = new FakeServer()
    expired.failPull = { call: 1, error: new RemoteError('expired', 'JWT expired') }
    const onExpired = vi.fn()
    expect(await engine(local, expired, 'signed_in', onExpired).syncNow()).toEqual({ status: 'expired' })
    expect(onExpired).toHaveBeenCalled()

    const broken = new FakeServer()
    broken.failPull = { call: 1, error: new RemoteError('error', 'boom') }
    expect(await engine(local, broken).syncNow()).toEqual({ status: 'error', message: 'boom' })
  })

  it('push-only mode skips the pull', async () => {
    const local = device()
    await local.foods.put(food('f1', 'Rice', 10))
    const server = new FakeServer()
    expect(await engine(local, server).syncNow({ pushOnly: true })).toEqual({ status: 'ok', pushed: 1, pulled: 0 })
    expect(server.pulls).toBe(0)
  })
})

describe('clearSyncState', () => {
  it('forgets what was synced and the pull cursor, and keeps the data', async () => {
    const local = device()
    const server = new FakeServer()
    await local.foods.put(food('f1', 'Rice', 10))
    server.seed({ kind: 'food', id: 'f2', data: food('f2', 'Oats', 5), updatedAt: 5 })
    await engine(local, server).syncNow()
    await clearSyncState(local)
    expect(await local.syncMeta.count()).toBe(0)
    expect(await local.syncState.get('pullCursor')).toBeUndefined()
    expect(await local.foods.count()).toBe(2)
  })
})

describe('Dexie version 2', () => {
  it('keeps the data of a version 1 database', async () => {
    const name = `upgrade-${Math.random()}`
    const { Dexie } = await import('dexie')
    const v1 = new Dexie(name)
    v1.version(1).stores({ foods: 'id, barcode, updatedAt', meals: 'id, updatedAt', dayTypes: 'id', dayLogs: 'date' })
    await v1.table('foods').put(food('f1', 'Rice', 10))
    await v1.table('dayLogs').put(log('2026-12-30', 20, ['Oats']))
    v1.close()

    const v2 = new GymDb(name)
    dbs.push(v2)
    expect((await v2.foods.get('f1'))?.name).toBe('Rice')
    expect((await v2.dayLogs.get('2026-12-30'))?.entries).toHaveLength(1)
    expect(await v2.syncMeta.count()).toBe(0)
    expect(v2.verno).toBe(3)
  })

  it('resets records the owner never edited, so a device upgraded from version 1 cannot overwrite the server', async () => {
    const name = `upgrade-${Math.random()}`
    const { Dexie } = await import('dexie')
    const v1 = new Dexie(name)
    v1.version(1).stores({ foods: 'id, barcode, updatedAt', meals: 'id, updatedAt', dayTypes: 'id', dayLogs: 'date' })
    const recent = 5_000_000
    // Plan 1 stamped seeded and untouched records with real times.
    await v1.table('dayTypes').bulkPut([dayType('training', DEFAULT_TARGETS.training.kcal, recent), dayType('rest', DEFAULT_TARGETS.rest.kcal, recent)])
    await v1.table('dayLogs').bulkPut([
      log('2026-12-30', recent),
      { ...log('2026-12-29', recent, ['Eaten']), touched: true },
    ])
    // A day type the owner changed keeps its time.
    v1.close()

    // The phone edited its targets earlier than the laptop's seeded copy was stamped.
    const server = new FakeServer()
    const phone = device()
    await phone.dayTypes.put(dayType('training', 2600, recent - 1000))
    await phone.dayLogs.put({ ...log('2026-12-30', recent - 1000, ['Phone breakfast']), touched: true })
    await engine(phone, server).syncNow()

    const laptop = new GymDb(name)
    dbs.push(laptop)
    expect((await laptop.dayTypes.get('training'))?.updatedAt).toBe(0)
    expect((await laptop.dayLogs.get('2026-12-30'))?.updatedAt).toBe(0)
    expect((await laptop.dayLogs.get('2026-12-29'))?.updatedAt).toBe(recent)

    await engine(laptop, server).syncNow()
    await engine(phone, server).syncNow()
    for (const d of [laptop, phone]) {
      expect((await d.dayTypes.get('training'))?.targets.kcal).toBe(2600)
      expect((await d.dayLogs.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['Phone breakfast'])
    }
    expect(server.get('dayType', 'training')?.updatedAt).toBe(recent - 1000)
  })

  it('also resets the defaults the first builds shipped (2400 / 2100 kcal)', async () => {
    const name = `upgrade-${Math.random()}`
    const { Dexie } = await import('dexie')
    const v1 = new Dexie(name)
    v1.version(1).stores({ foods: 'id, barcode, updatedAt', meals: 'id, updatedAt', dayTypes: 'id', dayLogs: 'date' })
    await v1.table('dayTypes').bulkPut([dayType('training', 2400, 90), dayType('rest', 2100, 90)])
    v1.close()
    const v2 = new GymDb(name)
    dbs.push(v2)
    expect((await v2.dayTypes.get('training'))?.updatedAt).toBe(0)
    expect((await v2.dayTypes.get('rest'))?.updatedAt).toBe(0)
  })

  it('keeps the time of a day type the owner changed', async () => {
    const name = `upgrade-${Math.random()}`
    const { Dexie } = await import('dexie')
    const v1 = new Dexie(name)
    v1.version(1).stores({ foods: 'id, barcode, updatedAt', meals: 'id, updatedAt', dayTypes: 'id', dayLogs: 'date' })
    await v1.table('dayTypes').bulkPut([
      dayType('training', 2600, 70),
      { ...dayType('rest', DEFAULT_TARGETS.rest.kcal, 80), mealIds: ['m1'] },
    ])
    v1.close()
    const v2 = new GymDb(name)
    dbs.push(v2)
    expect((await v2.dayTypes.get('training'))?.updatedAt).toBe(70)
    expect((await v2.dayTypes.get('rest'))?.updatedAt).toBe(80)
  })
})

describe('sign-out during a sync', () => {
  it('leaves the sync state cleared', async () => {
    const local = device()
    await local.foods.put(food('f1', 'Rice', 10))
    const server = new FakeServer()
    server.seed({ kind: 'food', id: 'f2', data: food('f2', 'Oats', 5), updatedAt: 5 })
    let release!: () => void
    server.pushGate = new Promise((r) => (release = r))
    const eng = engine(local, server)
    const running = eng.syncNow()
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1))
    const signingOut = eng.reset()
    release()
    await running
    await signingOut
    expect(await local.syncMeta.count()).toBe(0)
    expect(await local.syncState.get('pullCursor')).toBeUndefined()
    expect(await local.syncState.get('lastSyncedAt')).toBeUndefined()
  })
})

describe('training records', () => {
  const session = (id: string, name: string, updatedAt: number) => ({ id, name, exercises: [{ id: 'e1', name: 'Row', sets: 3, reps: 10 }], updatedAt })

  it('pushes and pulls sessions and the schedule', async () => {
    const a = device()
    const b = device()
    const server = new FakeServer()
    await a.sessions.put(session('s1', 'Back', 10))
    await a.schedule.put({ id: 'week', days: ['s1', null, null, null, null, null, null], updatedAt: 20 })
    expect(await engine(a, server).syncNow()).toMatchObject({ status: 'ok', pushed: 2 })
    await engine(b, server).syncNow()
    expect((await b.sessions.get('s1'))?.name).toBe('Back')
    expect((await b.schedule.get('week'))?.days[0]).toBe('s1')
  })

  it('one device reorders the week while the other edits a session: both survive', async () => {
    const a = device()
    const b = device()
    const server = new FakeServer()
    await a.sessions.put(session('s1', 'Back', 10))
    await a.schedule.put({ id: 'week', days: ['s1', null, null, null, null, null, null], updatedAt: 10 })
    await engine(a, server).syncNow()
    await engine(b, server).syncNow()
    await a.schedule.put({ id: 'week', days: [null, null, null, 's1', null, null, null], updatedAt: 30 })
    await b.sessions.put(session('s1', 'Back and biceps', 40))
    for (const d of [a, b, a]) await engine(d, server).syncNow()
    for (const d of [a, b]) {
      expect((await d.schedule.get('week'))?.days[3]).toBe('s1')
      expect((await d.sessions.get('s1'))?.name).toBe('Back and biceps')
    }
  })

  it('never pushes the seeded, never-set week', async () => {
    const local = device()
    await local.schedule.put({ id: 'week', days: Array(7).fill(null), updatedAt: 0 })
    const server = new FakeServer()
    expect(await engine(local, server).syncNow()).toMatchObject({ status: 'ok', pushed: 0 })
    expect(server.rows.size).toBe(0)
  })
})

describe('Dexie version 3', () => {
  it('forgets the pull cursor, so a full pull fetches the kinds an older build skipped', async () => {
    const name = `v3-${Math.random()}`
    const { Dexie } = await import('dexie')
    const v2 = new Dexie(name)
    v2.version(1).stores({ foods: 'id, barcode, updatedAt', meals: 'id, updatedAt', dayTypes: 'id', dayLogs: 'date' })
    v2.version(2).stores({ syncMeta: 'key', syncState: 'name' })
    const server = new FakeServer()
    server.seed({ kind: 'session', id: 's1', data: { id: 's1', name: 'Back', exercises: [], updatedAt: 5 }, updatedAt: 5 })
    // The older build pulled past the session (it didn't know the kind) and moved its cursor on.
    server.seed({ kind: 'food', id: 'f1', data: food('f1', 'Rice', 6), updatedAt: 6 })
    await v2.table('syncState').put({ name: 'pullCursor', value: server.get('food', 'f1')!.serverUpdatedAt })
    await v2.table('foods').put(food('f1', 'Rice', 6))
    v2.close()
    server.tick(10 * 60 * 1_000_000) // well past the 5-minute overlap

    const v3 = new GymDb(name)
    dbs.push(v3)
    expect(await v3.syncState.get('pullCursor')).toBeUndefined()
    await engine(v3, server).syncNow()
    expect((await v3.sessions.get('s1'))?.name).toBe('Back')
    expect(v3.verno).toBe(3)
  })
})

