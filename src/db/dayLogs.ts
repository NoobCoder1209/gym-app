import { localDate } from '../core/date'
import type { DayLog, LogEntry } from '../core/types'
import { db } from './db'

const HISTORY_DAYS = 60

const eaten = (e: LogEntry) => e.ticked || !e.planned

/** Logs from the last 60 days, newest first. */
function recentLogs(today: string): Promise<DayLog[]> {
  const [y, m, d] = today.split('-').map(Number)
  const cutoff = localDate(new Date(y, m - 1, d - HISTORY_DAYS))
  return db.dayLogs.where('date').aboveOrEqual(cutoff).reverse().toArray()
}

export const dayLogsRepo = {
  get(date: string): Promise<DayLog | undefined> {
    return db.dayLogs.get(date)
  },

  async put(log: DayLog): Promise<void> {
    await db.dayLogs.put({ ...log, updatedAt: Date.now() })
  },

  /** Returns the day's log, creating it with `create` in the same transaction if it does not exist yet. */
  async getOrCreate(date: string, create: () => Promise<DayLog>): Promise<DayLog> {
    return db.transaction('rw', [db.dayLogs, db.dayTypes, db.meals, db.foods], async () => {
      const existing = await db.dayLogs.get(date)
      if (existing) return existing
      const log = { ...(await create()), date, updatedAt: Date.now() }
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
