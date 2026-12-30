import { setTodaySession } from '../core/day'
import type { DayLog, DayType } from '../core/types'
import { db } from './db'
import { dayTypesRepo } from './dayTypes'
import { mealsRepo } from './meals'
import { stamp } from './stamp'

/**
 * Prepares "make today this session" (or rest, for null): a live session means a training day
 * with a fresh copy of it; a missing or deleted one means rest. When the day type of the day it
 * is applied to changes, the meals nobody ticked or changed follow it. Returns the change to apply to a stored day.
 */
export async function sessionChange(sessionId: string | null): Promise<{ fn: (log: DayLog) => DayLog; dayType: DayType }> {
  const found = sessionId ? await db.sessions.get(sessionId) : undefined
  const session = found && found.deletedAt === undefined ? found : null
  const [dayType, meals, foods] = await Promise.all([
    dayTypesRepo.get(session ? 'training' : 'rest'),
    mealsRepo.all(),
    db.foods.toArray().then((fs) => new Map(fs.map((f) => [f.id, f]))),
  ])
  // Decided against the day the change is applied to (the stored one), not the one seen when
  // picking: another device or tab may have switched it in between.
  return { fn: (log) => setTodaySession(log, session, dayType, meals, foods, dayType.id !== log.dayType), dayType }
}

/** Applies a session change to a stored day (read-modify-write), marking it touched. */
export async function applySession(date: string, sessionId: string | null): Promise<void> {
  if (!(await db.dayLogs.get(date))) return
  const { fn } = await sessionChange(sessionId)
  await db.transaction('rw', db.dayLogs, async () => {
    const stored = await db.dayLogs.get(date)
    if (!stored) return
    await db.dayLogs.put({ ...fn(stored), touched: true, updatedAt: stamp(stored) })
  })
}
