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

function records<T>(value: unknown, table: string, key: string): T[] {
  if (!Array.isArray(value)) throw new BackupError(`The backup has no ${table} list.`)
  for (const r of value) {
    if (!isObj(r) || typeof r[key] !== 'string' || !r[key]) throw new BackupError(`The backup has a broken ${table} record.`)
  }
  return value as T[]
}

/** Parses and checks a backup file without changing anything. */
export async function readBackup(file: Blob): Promise<Backup> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new BackupError('This file is not a backup from this app.')
  }
  if (!isObj(data) || data.version !== BACKUP_VERSION) throw new BackupError('This file is not a backup from this app.')
  return {
    version: BACKUP_VERSION,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    foods: records<Food>(data.foods, 'foods', 'id'),
    meals: records<Meal>(data.meals, 'meals', 'id'),
    dayTypes: records<DayType>(data.dayTypes, 'day types', 'id'),
    dayLogs: records<DayLog>(data.dayLogs, 'days', 'date'),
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
