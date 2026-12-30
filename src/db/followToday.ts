import { localDate } from '../core/date'
import type { DayType } from '../core/types'
import { db as defaultDb, type GymDb } from './db'
import { stamp } from './stamp'

/**
 * Today's log follows its day type's targets until the day is over, however the day type
 * changed: an edit here, a sync, or a restore. Call it inside a transaction that covers
 * `dayLogs`, after the day type (and any day log of the same batch) was written.
 *
 * A touched day takes the targets as a real edit: a new stamp, so the change syncs. An untouched
 * day keeps its stored stamp, whatever it is: 0 for a day the app built, so a server copy still
 * wins over it, or the real stamp it got from a sync or a restore. Either way it stays untouched.
 *
 * Returns true when it restamped a touched day (a write the next push must send).
 */
export async function followTodayTargets(d: DayType, db: GymDb = defaultDb, today: string = localDate()): Promise<boolean> {
  const log = await db.dayLogs.get(today)
  if (!log || log.dayType !== d.id || log.deletedAt !== undefined) return false
  if (JSON.stringify(log.targets) === JSON.stringify(d.targets)) return false
  const updatedAt = log.touched ? stamp(log) : log.updatedAt
  await db.dayLogs.put({ ...log, targets: { ...d.targets }, updatedAt })
  return log.touched === true
}
