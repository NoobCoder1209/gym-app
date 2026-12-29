import type { DayLog } from '../core/types'
import { db } from './db'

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

  /** Grams of the most recent portion eaten of a food (ticked or ad-hoc), on any day. */
  async lastGramsFor(foodId: string): Promise<number | undefined> {
    const logs = await db.dayLogs.reverse().toArray()
    for (const log of logs) {
      for (let e = log.entries.length - 1; e >= 0; e--) {
        const entry = log.entries[e]
        if (entry.planned && !entry.ticked) continue
        const items = entry.items
        for (let i = items.length - 1; i >= 0; i--) if (items[i].foodId === foodId) return items[i].grams
      }
    }
    return undefined
  },
}
