import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Food } from '../core/types'
import { db } from './db'
import { dayLogsRepo } from './dayLogs'
import { dayTypesRepo } from './dayTypes'
import { foodsRepo } from './foods'
import { mealsRepo } from './meals'

type FoodInput = Parameters<typeof foodsRepo.put>[0]

const yogurt: FoodInput = {
  name: 'Yogurt',
  nameOriginal: 'Кисело мляко',
  barcode: '3800000000017',
  per100: { kcal: 63, protein: 3.2, carbs: 4.4, fat: 3.6, fibre: 0 },
  per: 'g',
  units: [{ label: 'cup', grams: 400 }],
  source: 'off',
}

const rice: FoodInput = {
  name: 'Rice',
  per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 },
  per: 'g',
  units: [],
  source: 'manual',
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('foodsRepo', () => {
  it('round-trips a food and assigns id and updatedAt', async () => {
    const saved = await foodsRepo.put(yogurt)
    expect(saved.id).toMatch(/[0-9a-f-]{36}/)
    expect(await foodsRepo.get(saved.id)).toEqual(saved)
    expect(await foodsRepo.all()).toEqual([saved])
  })

  it('searches the original (Bulgarian) name', async () => {
    const saved = await foodsRepo.put(yogurt)
    await foodsRepo.put(rice)
    expect((await foodsRepo.search('кисело')).map((f) => f.id)).toEqual([saved.id])
  })

  it('searches the English name case-insensitively', async () => {
    const saved = await foodsRepo.put(yogurt)
    await foodsRepo.put(rice)
    expect((await foodsRepo.search('yog')).map((f) => f.id)).toEqual([saved.id])
    expect((await foodsRepo.search('YOG')).map((f) => f.id)).toEqual([saved.id])
    expect((await foodsRepo.search('КИСЕЛО')).map((f) => f.id)).toEqual([saved.id])
  })

  it('finds a food by barcode', async () => {
    const saved = await foodsRepo.put(yogurt)
    expect(await foodsRepo.byBarcode('3800000000017')).toEqual(saved)
    expect(await foodsRepo.byBarcode('0000000000000')).toBeUndefined()
  })

  it('does not store or match an empty barcode', async () => {
    const manual = await foodsRepo.put({ ...yogurt, barcode: '  ' })
    expect(manual.barcode).toBeUndefined()
    expect(await foodsRepo.byBarcode('')).toBeUndefined()
    expect(await foodsRepo.byBarcode('   ')).toBeUndefined()
  })

  it('excludes soft-deleted foods from all, search and byBarcode', async () => {
    const saved = await foodsRepo.put(yogurt)
    await foodsRepo.remove(saved.id)
    expect((await foodsRepo.get(saved.id))?.deletedAt).toEqual(expect.any(Number))
    expect(await foodsRepo.all()).toEqual([])
    expect(await foodsRepo.search('yog')).toEqual([])
    expect(await foodsRepo.byBarcode('3800000000017')).toBeUndefined()
  })
})

describe('mealsRepo', () => {
  it('round-trips a meal', async () => {
    const meal = await mealsRepo.put({ name: 'Chicken rice', items: [{ foodId: 'f1', grams: 200 }] })
    expect(await mealsRepo.get(meal.id)).toEqual(meal)
    expect(await mealsRepo.all()).toEqual([meal])
  })

  it('remove soft-deletes and drops the meal from every day type', async () => {
    const oats = await mealsRepo.put({ name: 'Oats + whey', items: [] })
    const lunch = await mealsRepo.put({ name: 'Chicken rice', items: [] })
    const training = await dayTypesRepo.get('training')
    await dayTypesRepo.put({ ...training, mealIds: [oats.id, lunch.id] })
    const rest = await dayTypesRepo.get('rest')
    await dayTypesRepo.put({ ...rest, mealIds: [oats.id] })

    await mealsRepo.remove(oats.id)

    expect((await mealsRepo.all()).map((m) => m.id)).toEqual([lunch.id])
    expect((await mealsRepo.get(oats.id))?.deletedAt).toEqual(expect.any(Number))
    expect((await dayTypesRepo.get('training')).mealIds).toEqual([lunch.id])
    expect((await dayTypesRepo.get('rest')).mealIds).toEqual([])
  })
})

describe('dayTypesRepo', () => {
  it('seeds rest defaults on an empty database', async () => {
    const rest = await dayTypesRepo.get('rest')
    expect(rest.id).toBe('rest')
    expect(rest.targets).toEqual({ kcal: 2150, protein: 160, carbs: 205, fat: 70, fibre: 30 })
    expect(rest.mealIds).toEqual([])
  })

  it('seeds defaults whose kcal matches the macros (4/4/9/2)', async () => {
    for (const id of ['training', 'rest'] as const) {
      const t = (await dayTypesRepo.get(id)).targets
      expect(t.kcal).toBe(t.protein * 4 + t.carbs * 4 + t.fat * 9 + t.fibre * 2)
    }
  })

  it('seeds training defaults on an empty database', async () => {
    const training = await dayTypesRepo.get('training')
    expect(training.targets).toEqual({ kcal: 2450, protein: 160, carbs: 280, fat: 70, fibre: 30 })
  })

  it('persists edits', async () => {
    const rest = await dayTypesRepo.get('rest')
    await dayTypesRepo.put({ ...rest, targets: { ...rest.targets, kcal: 2000 } })
    expect((await dayTypesRepo.get('rest')).targets.kcal).toBe(2000)
    expect((await dayTypesRepo.get('training')).targets.kcal).toBe(2450)
  })
})

describe('dayLogsRepo', () => {
  it('round-trips a day log by date', async () => {
    await dayLogsRepo.put({ date: '2026-12-29', dayType: 'rest', entries: [], updatedAt: 0 })
    expect((await dayLogsRepo.get('2026-12-29'))?.dayType).toBe('rest')
    expect(await dayLogsRepo.get('2026-12-30')).toBeUndefined()
  })
})

describe('updatedAt', () => {
  it('every put sets updatedAt to now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    vi.setSystemTime(1_000)
    const food = await foodsRepo.put(rice)
    const meal = await mealsRepo.put({ name: 'Lunch', items: [] })
    const rest = await dayTypesRepo.get('rest')
    await dayTypesRepo.put(rest)
    await dayLogsRepo.put({ date: '2026-12-29', dayType: 'rest', entries: [], updatedAt: 0 })
    expect(food.updatedAt).toBe(1_000)
    expect(meal.updatedAt).toBe(1_000)
    expect((await dayTypesRepo.get('rest')).updatedAt).toBe(1_000)
    expect((await dayLogsRepo.get('2026-12-29'))?.updatedAt).toBe(1_000)

    vi.setSystemTime(2_000)
    const food2: Food = await foodsRepo.put({ ...food, name: 'White rice' })
    const meal2 = await mealsRepo.put({ ...meal, name: 'Big lunch' })
    await dayTypesRepo.put(await dayTypesRepo.get('rest'))
    await dayLogsRepo.put((await dayLogsRepo.get('2026-12-29'))!)
    expect(food2.id).toBe(food.id)
    expect(food2.updatedAt).toBe(2_000)
    expect((await foodsRepo.get(food.id))?.updatedAt).toBe(2_000)
    expect(meal2.updatedAt).toBe(2_000)
    expect((await dayTypesRepo.get('rest')).updatedAt).toBe(2_000)
    expect((await dayLogsRepo.get('2026-12-29'))?.updatedAt).toBe(2_000)
  })
})

describe('barcode normalisation', () => {
  it('stores UPC-A as EAN-13 and finds it by either form', async () => {
    const saved = await foodsRepo.put({ ...rice, barcode: '012345678905' })
    expect(saved.barcode).toBe('0012345678905')
    expect((await foodsRepo.byBarcode('0012345678905'))?.id).toBe(saved.id)
    expect((await foodsRepo.byBarcode('012345678905'))?.id).toBe(saved.id)
  })
})

describe('dayLogsRepo.lastGramsFor', () => {
  it('finds the most recent portion of a food across days', async () => {
    const item = (foodId: string, grams: number) => ({
      itemId: `${foodId}-${grams}`,
      foodId,
      foodName: foodId,
      grams,
      per100: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 },
    })
    const entry = (items: ReturnType<typeof item>[]) => ({ id: items[0].itemId, name: 'x', items, planned: false, ticked: false })
    await dayLogsRepo.put({ date: '2026-12-28', dayType: 'rest', updatedAt: 0, entries: [entry([item('rice', 300)])] })
    await dayLogsRepo.put({ date: '2026-12-29', dayType: 'rest', updatedAt: 0, entries: [entry([item('rice', 180), item('oats', 40)])] })
    await dayLogsRepo.put({
      date: '2026-12-30',
      dayType: 'rest',
      updatedAt: 0,
      entries: [entry([item('oats', 60)]), { ...entry([item('rice', 999)]), planned: true, ticked: false }],
    })
    expect(await dayLogsRepo.lastGramsFor('rice')).toBe(180)
    expect(await dayLogsRepo.lastGramsFor('oats')).toBe(60)
    expect(await dayLogsRepo.lastGramsFor('nope')).toBeUndefined()
  })
})

describe('dayLogsRepo recent history', () => {
  const item = (foodId: string, grams: number) => ({
    itemId: `${foodId}-${grams}`,
    foodId,
    foodName: foodId,
    grams,
    per100: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 },
  })
  const eaten = (foodId: string, grams: number) => ({ id: `${foodId}${grams}`, name: 'x', items: [item(foodId, grams)], planned: false, ticked: false })

  it('lastGramsFor only looks at the last 60 days', async () => {
    await dayLogsRepo.put({ date: '2026-10-30', dayType: 'rest', updatedAt: 0, entries: [eaten('rice', 300)] })
    await dayLogsRepo.put({ date: '2026-11-01', dayType: 'rest', updatedAt: 0, entries: [eaten('oats', 40)] })
    expect(await dayLogsRepo.lastGramsFor('rice', '2026-12-30')).toBeUndefined()
    expect(await dayLogsRepo.lastGramsFor('oats', '2026-12-30')).toBe(40)
  })

  it('lastEatenDates maps each food to the latest day it was eaten', async () => {
    await dayLogsRepo.put({ date: '2026-12-28', dayType: 'rest', updatedAt: 0, entries: [eaten('rice', 300), eaten('oats', 40)] })
    await dayLogsRepo.put({
      date: '2026-12-29',
      dayType: 'rest',
      updatedAt: 0,
      entries: [eaten('oats', 50), { ...eaten('milk', 200), planned: true, ticked: false }],
    })
    const dates = await dayLogsRepo.lastEatenDates('2026-12-30')
    expect(Object.fromEntries(dates)).toEqual({ rice: '2026-12-28', oats: '2026-12-29' })
  })
})

describe('sync-friendly timestamps', () => {
  it('seeded day types are untouched (updatedAt 0) until edited', async () => {
    expect((await dayTypesRepo.get('training')).updatedAt).toBe(0)
    expect((await dayTypesRepo.get('rest')).updatedAt).toBe(0)
  })

  it('a day log created by getOrCreate is untouched (updatedAt 0)', async () => {
    const log = await dayLogsRepo.getOrCreate('2026-12-30', async () => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 123 }))
    expect(log.updatedAt).toBe(0)
    expect((await dayLogsRepo.get('2026-12-30'))?.updatedAt).toBe(0)
  })

  it('an edit always beats the version it was based on, even if that came from a clock ahead', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const ahead = 50_000
    const food = await foodsRepo.put({ ...rice, id: 'f1' })
    await db.foods.update('f1', { updatedAt: ahead })
    expect((await foodsRepo.put({ ...food, name: 'Edited' })).updatedAt).toBe(ahead + 1)
    await foodsRepo.remove('f1')
    expect((await foodsRepo.get('f1'))?.updatedAt).toBe(ahead + 2)

    const meal = await mealsRepo.put({ id: 'm1', name: 'Bowl', items: [] })
    await db.meals.update('m1', { updatedAt: ahead })
    expect((await mealsRepo.put({ ...meal, name: 'Bowl 2' })).updatedAt).toBe(ahead + 1)

    const rest = await dayTypesRepo.get('rest')
    await db.dayTypes.put({ ...rest, updatedAt: ahead })
    await dayTypesRepo.put(rest)
    expect((await dayTypesRepo.get('rest')).updatedAt).toBe(ahead + 1)

    await db.dayLogs.put({ date: '2026-12-30', dayType: 'rest', entries: [], updatedAt: ahead })
    await dayLogsRepo.put({ date: '2026-12-30', dayType: 'rest', entries: [], updatedAt: 0 })
    expect((await dayLogsRepo.get('2026-12-30'))?.updatedAt).toBe(ahead + 1)
  })
})

describe('deleted day logs', () => {
  it('are left out of history and recents', async () => {
    const entry = { id: 'e', name: 'x', planned: false, ticked: false, items: [{ itemId: 'i', foodId: 'rice', foodName: 'Rice', grams: 300, per100: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 } }] }
    await db.dayLogs.put({ date: '2026-12-29', dayType: 'rest', updatedAt: 1, entries: [entry], deletedAt: 1 })
    expect(await dayLogsRepo.lastGramsFor('rice', '2026-12-30')).toBeUndefined()
    expect((await dayLogsRepo.lastEatenDates('2026-12-30')).size).toBe(0)
  })

  it('getOrCreate starts a new day over a deleted one', async () => {
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'rest', updatedAt: 70, entries: [], deletedAt: 70 })
    const log = await dayLogsRepo.getOrCreate('2026-12-30', async () => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0 }))
    expect(log.deletedAt).toBeUndefined()
    expect(log.dayType).toBe('training')
    expect(log.updatedAt).toBeGreaterThan(70)
  })
})

describe('putUntouched', () => {
  it('does not overwrite a day a sync wrote in the meantime', async () => {
    const { applyRemote } = await import('../sync/records')
    const read = await dayLogsRepo.getOrCreate('2026-12-30', async () => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0 }))
    await applyRemote([
      { kind: 'dayLog', id: '2026-12-30', data: { date: '2026-12-30', dayType: 'rest', entries: [{ id: 'e', name: 'From phone', planned: false, ticked: false, items: [] }], updatedAt: 9 }, updatedAt: 9 },
    ])
    const rebuilt = { ...read, entries: [{ id: 'r', name: 'Rebuilt', planned: true, ticked: false, items: [] }] }
    expect(await dayLogsRepo.putUntouched(rebuilt, read)).toBe(false)
    expect((await dayLogsRepo.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['From phone'])
  })

  it('writes over the untouched copy it was based on', async () => {
    const read = await dayLogsRepo.getOrCreate('2026-12-30', async () => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0 }))
    const rebuilt = { ...read, entries: [{ id: 'r', name: 'Rebuilt', planned: true, ticked: false, items: [] }] }
    expect(await dayLogsRepo.putUntouched(rebuilt, read)).toBe(true)
    expect((await dayLogsRepo.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['Rebuilt'])
    expect((await dayLogsRepo.get('2026-12-30'))?.updatedAt).toBe(0)
  })
})

describe('putUntouched with overlapping loads', () => {
  it('the second of two loads that read the same day does not overwrite the first', async () => {
    const read = await dayLogsRepo.getOrCreate('2026-12-30', async () => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0 }))
    const first = { ...read, entries: [{ id: 'a', name: 'From load 1', planned: true, ticked: false, items: [] }] }
    const second = { ...read, entries: [{ id: 'b', name: 'From load 2', planned: true, ticked: false, items: [] }] }
    expect(await dayLogsRepo.putUntouched(first, read)).toBe(true)
    // Both still have updatedAt 0, but load 2 was based on a copy that is gone.
    expect(await dayLogsRepo.putUntouched(second, read)).toBe(false)
    expect((await dayLogsRepo.get('2026-12-30'))?.entries.map((e) => e.name)).toEqual(['From load 1'])
  })
})

describe('dayLogsRepo.range', () => {
  const day = (date: string, extra = {}) => db.dayLogs.put({ date, dayType: 'training', entries: [], updatedAt: 1, ...extra })

  it('includes the first and the last day, and nothing from the months around it', async () => {
    for (const d of ['2026-11-30', '2026-12-01', '2026-12-15', '2026-12-31', '2027-01-01']) await day(d)
    expect((await dayLogsRepo.range('2026-12-01', '2026-12-31')).map((l) => l.date)).toEqual(['2026-12-01', '2026-12-15', '2026-12-31'])
  })

  it('leaves out deleted days', async () => {
    await day('2026-12-02')
    await day('2026-12-03', { deletedAt: 5 })
    expect((await dayLogsRepo.range('2026-12-01', '2026-12-31')).map((l) => l.date)).toEqual(['2026-12-02'])
  })

  it('works across December to January', async () => {
    for (const d of ['2026-12-31', '2027-01-01', '2027-01-02']) await day(d)
    expect((await dayLogsRepo.range('2026-12-31', '2027-01-01')).map((l) => l.date)).toEqual(['2026-12-31', '2027-01-01'])
  })

  it('uses one indexed range query, not a table scan', async () => {
    const where = vi.spyOn(db.dayLogs, 'where')
    const toArray = vi.spyOn(db.dayLogs, 'toArray')
    await dayLogsRepo.range('2026-12-01', '2026-12-31')
    expect(where).toHaveBeenCalledWith('date')
    expect(toArray).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})

describe('dayTypesRepo.put keeps today\'s targets snapshot in step', () => {
  const at = () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
  }
  const targets = (kcal: number) => ({ kcal, protein: 1, carbs: 1, fat: 1, fibre: 1 })

  it('editing training targets updates today\'s snapshot but not yesterday\'s', async () => {
    at()
    await db.dayLogs.put({ date: '2026-12-29', dayType: 'training', entries: [], updatedAt: 5, touched: true, targets: targets(2000) })
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 5, touched: true, targets: targets(2000) })
    const training = await dayTypesRepo.get('training')
    await dayTypesRepo.put({ ...training, targets: targets(2600) })
    expect((await dayLogsRepo.get('2026-12-29'))?.targets?.kcal).toBe(2000)
    const today = await dayLogsRepo.get('2026-12-30')
    expect(today?.targets?.kcal).toBe(2600)
    // A touched day is a real edit: it gets a new stamp, so the change syncs.
    expect(today?.updatedAt).toBeGreaterThan(5)
  })

  it('an untouched today keeps its stamp (0 stays 0) and stays untouched', async () => {
    at()
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0, targets: targets(2000) })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), targets: targets(2600) })
    const today = await dayLogsRepo.get('2026-12-30')
    expect(today).toMatchObject({ updatedAt: 0, targets: targets(2600) })
    expect(today?.touched).toBeUndefined()
  })

  it('leaves today alone when it is the other day type, or deleted', async () => {
    at()
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'rest', entries: [], updatedAt: 5, targets: targets(2000) })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), targets: targets(2600) })
    expect((await dayLogsRepo.get('2026-12-30'))?.targets?.kcal).toBe(2000)
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 5, deletedAt: 5, targets: targets(2000) })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), targets: targets(2700) })
    expect(await dayLogsRepo.get('2026-12-30')).toMatchObject({ updatedAt: 5, targets: targets(2000) })
  })
})

describe('putUntouched with a targets snapshot', () => {
  it('still matches its base copy when both carry targets', async () => {
    const t = { kcal: 2450, protein: 160, carbs: 280, fat: 70, fibre: 30 }
    const read = await dayLogsRepo.getOrCreate('2026-12-30', async () => ({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 0, targets: { ...t } }))
    expect(await dayLogsRepo.putUntouched({ ...read, targets: { ...t, kcal: 2500 } }, read)).toBe(true)
    expect((await dayLogsRepo.get('2026-12-30'))?.targets?.kcal).toBe(2500)
  })
})

describe('dayTypesRepo.put without a targets change', () => {
  it('same targets with other default meals leaves today\'s stamp alone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
    const training = await dayTypesRepo.get('training')
    await db.dayLogs.put({ date: '2026-12-30', dayType: 'training', entries: [], updatedAt: 5, touched: true, targets: { ...training.targets } })
    await dayTypesRepo.put({ ...training, mealIds: ['m1', 'm2'] })
    expect((await dayLogsRepo.get('2026-12-30'))?.updatedAt).toBe(5)
  })
})
