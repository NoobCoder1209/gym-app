import { localDate } from '../core/date'
import type { DayLog, LogEntry } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

const HISTORY_DAYS = 60

const eaten = (e: LogEntry) => e.ticked || !e.planned

/** Logs from the last 60 days, newest first. */
function recentLogs(today: string): Promise<DayLog[]> {
  const [y, m, d] = today.split('-').map(Number)
  const cutoff = localDate(new Date(y, m - 1, d - HISTORY_DAYS))
  return db.dayLogs
    .where('date')
    .aboveOrEqual(cutoff)
    .reverse()
    .filter((l) => l.deletedAt === undefined)
    .toArray()
}

export const dayLogsRepo = {
  get(date: string): Promise<DayLog | undefined> {
    return db.dayLogs.get(date)
  },

  /** The days from `from` to `to` (both included), oldest first, without deleted ones. One indexed query. */
  range(from: string, to: string): Promise<DayLog[]> {
    return db.dayLogs
      .where('date')
      .between(from, to, true, true)
      .filter((l) => l.deletedAt === undefined)
      .toArray()
  },

  /** Saves an edit made by the owner. */
  async put(log: DayLog): Promise<void> {
    await db.transaction('rw', db.dayLogs, async () => {
      await db.dayLogs.put({ ...log, updatedAt: stamp(await db.dayLogs.get(log.date)) })
    })
  },

  /**
   * Saves a day the owner hasn't touched (the app built it from the defaults) with `updatedAt: 0`,
   * so on a new phone the server's copy of the same day wins over it. Returns false and writes
   * nothing if the stored day changed since `basedOn` was read.
   */
  async putUntouched(log: DayLog, basedOn?: DayLog): Promise<boolean> {
    return db.transaction('rw', db.dayLogs, async () => {
      const stored = await db.dayLogs.get(log.date)
      // Only over a day that is still untouched: a sync (or the owner) may have written a real day
      // between reading it and now, and that must win.
      const untouched =
        stored !== undefined &&
        !stored.touched &&
        stored.deletedAt === undefined &&
        // Based on a copy: it must still be exactly that copy, even at stamp 0 (two overlapping
        // loads both start from the same untouched day; only the first may write).
        (basedOn !== undefined ? JSON.stringify(stored) === JSON.stringify(basedOn) : stored.updatedAt === 0)
      if (!untouched) return false
      // Keep the stored stamp: 0 for a never-edited day, or the real stamp of a day it matched. An
      // untouched day can carry a real stamp (it came from a sync or a restore); writing it as
      // untouched must not make it newer, or it would beat the copy the server has.
      await db.dayLogs.put({ ...log, updatedAt: stored.updatedAt })
      return true
    })
  },

  /**
   * Returns the day's log, creating it with `create` in the same transaction if it does not exist
   * yet. A created day is untouched (`updatedAt: 0`) until the owner changes it.
   */
  async getOrCreate(date: string, create: () => Promise<DayLog>): Promise<DayLog> {
    // The scope covers what `create` reads to build a day: day types, meals, foods, the schedule and sessions.
    return db.transaction('rw', [db.dayLogs, db.dayTypes, db.meals, db.foods, db.schedule, db.sessions], async () => {
      const existing = await db.dayLogs.get(date)
      if (existing && existing.deletedAt === undefined) return existing
      // Over a deleted day (a restore removed it), the new day must be newer than the deletion.
      const log: DayLog = { ...(await create()), date, updatedAt: existing ? stamp(existing) : 0 }
      delete log.deletedAt
      await db.dayLogs.put(log)
      return log
    })
  },

  /** Grams of the most recent portion eaten of a food (ticked or ad-hoc) in the last 60 days. */
  async lastGramsFor(foodId: string, today: string = localDate()): Promise<number | undefined> {
    for (const log of await recentLogs(today)) {
      for (let e = log.entries.length - 1; e >= 0; e--) {
        const entry = log.entries[e]
        if (!eaten(entry)) continue
        const items = entry.items
        for (let i = items.length - 1; i >= 0; i--) if (items[i].foodId === foodId) return items[i].grams
      }
    }
    return undefined
  },

  /** For each food eaten in the last 60 days, the latest date it was eaten. */
  async lastEatenDates(today: string = localDate()): Promise<Map<string, string>> {
    const dates = new Map<string, string>()
    for (const log of await recentLogs(today)) {
      for (const entry of log.entries) {
        if (!eaten(entry)) continue
        for (const item of entry.items) if (!dates.has(item.foodId)) dates.set(item.foodId, log.date)
      }
    }
    return dates
  },
}
