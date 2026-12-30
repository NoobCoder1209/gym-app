import type { DayLog, DayType, Food, Meal, TrainingSession, WeekSchedule } from '../core/types'
import { serverSnapshot } from '../sync/snapshot'
import { followTodayTargets } from './followToday'
import type { SyncRecord } from '../sync/records'
import { RemoteError } from '../sync/remote'
import { db } from './db'
import {
  checkDayLog,
  checkDayType,
  checkFood,
  checkMeal,
  checkSchedule,
  checkSession,
  InvalidRecordError,
  isObj,
  list,
} from './validate'

/** Version 2 (Plan 3) adds training sessions and the weekly schedule. Version 1 files still import. */
export const BACKUP_VERSION = 2

export type Backup = {
  version: 1 | 2
  exportedAt: string
  foods: Food[]
  meals: Meal[]
  dayTypes: DayType[]
  dayLogs: DayLog[]
  /** Missing in a version 1 file: then sessions are left as they are. */
  sessions?: TrainingSession[]
  /** Missing in a version 1 file, null when the week was never stored: then it is left as it is. */
  schedule?: WeekSchedule | null
}

export class BackupError extends Error {
  name = 'BackupError'
}

/** Every table, soft-deleted records included, as a versioned JSON file. */
export async function exportAll(): Promise<Blob> {
  const [foods, meals, dayTypes, dayLogs, sessions, schedule] = await Promise.all([
    db.foods.toArray(),
    db.meals.toArray(),
    db.dayTypes.toArray(),
    db.dayLogs.toArray(),
    db.sessions.toArray(),
    db.schedule.get('week'),
  ])
  const backup: Backup = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    foods,
    meals,
    dayTypes,
    dayLogs,
    sessions,
    schedule: schedule ?? null,
  }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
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
  if (!isObj(data) || (data.version !== 1 && data.version !== 2)) throw new BackupError('This file is not a backup from this app.')
  const version = data.version
  let foods: unknown[], meals: unknown[], dayTypes: unknown[], dayLogs: unknown[]
  let sessions: unknown[] | undefined
  let schedule: unknown
  try {
    foods = list(data.foods, 'foods')
    meals = list(data.meals, 'meals')
    dayTypes = list(data.dayTypes, 'day types')
    dayLogs = list(data.dayLogs, 'days')
    foods.forEach(checkFood)
    meals.forEach(checkMeal)
    dayTypes.forEach(checkDayType)
    dayLogs.forEach(checkDayLog)
    if (version === 2) {
      sessions = list(data.sessions, 'training sessions')
      sessions.forEach(checkSession)
      schedule = data.schedule ?? null
      if (schedule !== null) checkSchedule(schedule)
    }
  } catch (e) {
    if (e instanceof InvalidRecordError) throw new BackupError(e.message)
    throw e
  }
  return {
    version,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    foods: foods as Food[],
    meals: meals as Meal[],
    dayTypes: dayTypes as DayType[],
    dayLogs: dayLogs as DayLog[],
    ...(version === 2 ? { sessions: sessions as TrainingSession[], schedule: schedule as WeekSchedule | null } : {}),
  }
}

type RestoreOptions = {
  /**
   * Every record on the server, or null when sync is off or signed out. Defaults to the app's
   * Supabase project. Read before anything local changes.
   */
  serverRecords?: () => Promise<SyncRecord[] | null>
}

/**
 * Replaces everything on this device with the backup, in one transaction, and makes it the truth
 * on every device: restored records get `updatedAt = now` (and newer than the server's copy, in
 * case another device's clock is ahead), and when signed in, foods, meals and days the server has
 * but the backup doesn't are soft-deleted, so the next pull can't bring them back. Day types are
 * always two fixed records and are simply overwritten.
 */
export async function restoreBackup(b: Backup, { serverRecords = serverSnapshot }: RestoreOptions = {}): Promise<void> {
  let server: SyncRecord[] | null
  try {
    server = await serverRecords()
  } catch (e) {
    if (e instanceof RemoteError && e.reason === 'expired') {
      throw new BackupError('Sign in again to restore, so the restore reaches your other devices too.')
    }
    throw new BackupError('Connect to the internet to restore while signed in.')
  }
  const now = Date.now()
  const onServer = new Map((server ?? []).map((r) => [`${r.kind}:${r.id}`, r]))
  const at = (kind: string, id: string) => Math.max(now, (onServer.get(`${kind}:${id}`)?.updatedAt ?? 0) + 1)

  const foods = b.foods.map((f) => ({ ...f, updatedAt: at('food', f.id) }))
  const meals = b.meals.map((m) => ({ ...m, updatedAt: at('meal', m.id) }))
  const dayTypes = b.dayTypes.map((d) => ({ ...d, updatedAt: at('dayType', d.id) }))
  const dayLogs = b.dayLogs.map((l) => ({ ...l, updatedAt: at('dayLog', l.date) }))
  // A version 1 file knows nothing of sessions and the schedule: those stay as they are.
  const hasTraining = b.sessions !== undefined
  const sessions = (b.sessions ?? []).map((s) => ({ ...s, updatedAt: at('session', s.id) }))
  const schedule = b.schedule ? { ...b.schedule, updatedAt: at('schedule', 'week') } : null

  const inBackup = new Set([
    ...foods.map((f) => `food:${f.id}`),
    ...meals.map((m) => `meal:${m.id}`),
    ...dayLogs.map((l) => `dayLog:${l.date}`),
    ...sessions.map((s) => `session:${s.id}`),
  ])
  for (const r of server ?? []) {
    if (inBackup.has(`${r.kind}:${r.id}`) || !isObj(r.data)) continue
    // A full copy marked deleted, so the record stays valid everywhere.
    const tombstone = { ...r.data, deletedAt: now, updatedAt: at(r.kind, r.id) }
    switch (r.kind) {
      case 'food':
        foods.push({ ...(tombstone as Food), id: r.id })
        break
      case 'meal':
        meals.push({ ...(tombstone as Meal), id: r.id })
        break
      case 'dayLog':
        dayLogs.push({ ...(tombstone as DayLog), date: r.id })
        break
      case 'session':
        if (hasTraining) sessions.push({ ...(tombstone as TrainingSession), id: r.id })
        break
      case 'dayType':
      case 'schedule':
        // Fixed records: overwritten by the backup's copy, never deleted.
        break
    }
  }

  await db.transaction('rw', [db.foods, db.meals, db.dayTypes, db.dayLogs, db.sessions, db.schedule], async () => {
    await Promise.all([db.foods.clear(), db.meals.clear(), db.dayTypes.clear(), db.dayLogs.clear()])
    if (hasTraining) await db.sessions.clear()
    await Promise.all([
      db.foods.bulkPut(foods),
      db.meals.bulkPut(meals),
      db.dayTypes.bulkPut(dayTypes),
      db.dayLogs.bulkPut(dayLogs),
      ...(hasTraining ? [db.sessions.bulkPut(sessions)] : []),
      ...(schedule ? [db.schedule.put(schedule)] : []),
    ])
    // Today follows the restored day types' targets, as after an edit.
    for (const d of dayTypes) await followTodayTargets(d)
  })
}

/** Checks the file, then replaces all data with it. Throws `BackupError` and changes nothing if the file is bad. */
export async function importAll(file: Blob): Promise<void> {
  await restoreBackup(await readBackup(file))
}
