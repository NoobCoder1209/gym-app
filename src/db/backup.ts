import type { DayLog, DayType, Food, Meal } from '../core/types'
import { db } from './db'

export const BACKUP_VERSION = 1

export type Backup = {
  version: typeof BACKUP_VERSION
  exportedAt: string
  foods: Food[]
  meals: Meal[]
  dayTypes: DayType[]
  dayLogs: DayLog[]
}

export class BackupError extends Error {
  name = 'BackupError'
}

/** Every table, soft-deleted records included, as a versioned JSON file. */
export async function exportAll(): Promise<Blob> {
  const [foods, meals, dayTypes, dayLogs] = await Promise.all([
    db.foods.toArray(),
    db.meals.toArray(),
    db.dayTypes.toArray(),
    db.dayLogs.toArray(),
  ])
  const backup: Backup = { version: BACKUP_VERSION, exportedAt: new Date().toISOString(), foods, meals, dayTypes, dayLogs }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const
const DAY_TYPES = new Set(['training', 'rest'])
const DATE = /^\d{4}-\d{2}-\d{2}$/

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const isPositive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const isNutrients = (v: unknown) =>
  isObj(v) && NUTRIENTS.every((k) => typeof v[k] === 'number' && Number.isFinite(v[k]) && (v[k] as number) >= 0)

function check(ok: boolean, what: string): void {
  if (!ok) throw new BackupError(`The backup has a broken ${what}. Nothing was changed.`)
}

function list(value: unknown, what: string): unknown[] {
  check(Array.isArray(value), `${what} list`)
  return value as unknown[]
}

const optionalText = (v: unknown) => v === undefined || typeof v === 'string'

function checkFood(f: unknown) {
  check(isObj(f) && isText(f.id) && typeof f.name === 'string' && isNutrients(f.per100), 'food')
  const food = f as Record<string, unknown>
  check(food.per === 'g' || food.per === 'ml', 'food')
  check(food.mealId === undefined || isText(food.mealId), 'food')
  check(optionalText(food.nameOriginal) && optionalText(food.barcode), 'food')
  for (const u of list(food.units, 'food units')) check(isObj(u) && typeof u.label === 'string' && isPositive(u.grams), 'food unit')
}

function checkMeal(m: unknown) {
  check(isObj(m) && isText(m.id) && typeof m.name === 'string', 'meal')
  check((m as Record<string, unknown>).entered === undefined || (m as Record<string, unknown>).entered === true, 'meal')
  for (const i of list((m as Record<string, unknown>).items, 'meal items')) check(isObj(i) && isText(i.foodId) && isPositive(i.grams), 'meal item')
}

function checkDayType(d: unknown) {
  check(isObj(d) && DAY_TYPES.has(d.id as string) && isNutrients(d.targets), 'day type')
  check((d as Record<string, unknown>).kcalManual === undefined || (d as Record<string, unknown>).kcalManual === true, 'day type')
  for (const id of list((d as Record<string, unknown>).mealIds, 'day type meals')) check(isText(id), 'day type meal')
}

function checkDayLog(l: unknown) {
  check(isObj(l) && typeof l.date === 'string' && DATE.test(l.date) && DAY_TYPES.has(l.dayType as string), 'day')
  for (const e of list((l as Record<string, unknown>).entries, 'day entries')) {
    check(isObj(e) && isText(e.id) && typeof e.name === 'string', 'day entry')
    check(typeof (e as Record<string, unknown>).planned === 'boolean' && typeof (e as Record<string, unknown>).ticked === 'boolean', 'day entry')
    for (const i of list((e as Record<string, unknown>).items, 'day entry items')) {
      check(isObj(i) && isText(i.itemId) && isText(i.foodId) && typeof i.foodName === 'string' && isPositive(i.grams) && isNutrients(i.per100), 'day entry item')
    }
  }
}

const CHECKS = { food: checkFood, meal: checkMeal, dayType: checkDayType, dayLog: checkDayLog } as const

/** Whether a record from another source (sync) passes the same checks as a backup record. */
export function isValidRecord(kind: keyof typeof CHECKS, data: unknown): boolean {
  try {
    CHECKS[kind](data)
    return true
  } catch {
    return false
  }
}

/**
 * Parses and checks a backup file without changing anything. Every record is checked deeply, so a
 * bad file is rejected as a whole instead of being restored and breaking the app later.
 */
export async function readBackup(file: Blob): Promise<Backup> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new BackupError('This file is not a backup from this app.')
  }
  if (!isObj(data) || data.version !== BACKUP_VERSION) throw new BackupError('This file is not a backup from this app.')
  const foods = list(data.foods, 'foods')
  const meals = list(data.meals, 'meals')
  const dayTypes = list(data.dayTypes, 'day types')
  const dayLogs = list(data.dayLogs, 'days')
  foods.forEach(checkFood)
  meals.forEach(checkMeal)
  dayTypes.forEach(checkDayType)
  dayLogs.forEach(checkDayLog)
  return {
    version: BACKUP_VERSION,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    foods: foods as Food[],
    meals: meals as Meal[],
    dayTypes: dayTypes as DayType[],
    dayLogs: dayLogs as DayLog[],
  }
}

/** Replaces everything on this device with the backup, in one transaction. */
export async function restoreBackup(b: Backup): Promise<void> {
  await db.transaction('rw', [db.foods, db.meals, db.dayTypes, db.dayLogs], async () => {
    await Promise.all([db.foods.clear(), db.meals.clear(), db.dayTypes.clear(), db.dayLogs.clear()])
    await Promise.all([
      db.foods.bulkPut(b.foods),
      db.meals.bulkPut(b.meals),
      db.dayTypes.bulkPut(b.dayTypes),
      db.dayLogs.bulkPut(b.dayLogs),
    ])
  })
}

/** Checks the file, then replaces all data with it. Throws `BackupError` and changes nothing if the file is bad. */
export async function importAll(file: Blob): Promise<void> {
  await restoreBackup(await readBackup(file))
}
