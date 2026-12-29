import type { DayLog } from '../core/types'
import { db } from './db'

export const dayLogsRepo = {
  get(date: string): Promise<DayLog | undefined> {
    return db.dayLogs.get(date)
  },

  async put(log: DayLog): Promise<void> {
    await db.dayLogs.put({ ...log, updatedAt: Date.now() })
  },
}
