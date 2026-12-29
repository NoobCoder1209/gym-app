import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDb } from '../test/db'
import { nutrients, seedFood } from '../test/seed'
import { BackupError, exportAll, importAll, readBackup } from './backup'
import { db } from './db'
import { dayLogsRepo } from './dayLogs'
import { dayTypesRepo } from './dayTypes'
import { foodsRepo } from './foods'
import { mealsRepo } from './meals'

beforeEach(resetDb)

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
  await dayLogsRepo.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0 })
}

describe('backup', () => {
  it('round-trips every table, including soft-deleted records', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-30T10:00:00Z'))
    await seed()
    const before = await snapshot()

    const blob = await exportAll()
    const json = JSON.parse(await blob.text())
    expect(json.version).toBe(1)
    expect(json.exportedAt).toBe('2026-12-30T10:00:00.000Z')
    expect(json.foods).toHaveLength(2)
    vi.useRealTimers()

    await resetDb()
    await seedFood('Something else', nutrients(1))
    await importAll(blob)
    expect(await snapshot()).toEqual(before)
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
