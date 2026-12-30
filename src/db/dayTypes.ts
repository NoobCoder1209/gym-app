import { localDate } from '../core/date'
import { DEFAULT_TARGETS } from '../core/defaults'
import type { DayType, DayTypeId } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

export { DEFAULT_TARGETS } from '../core/defaults'

export const dayTypesRepo = {
  /**
   * Returns the day type, creating it with the default targets on first use. A seeded day type
   * has `updatedAt: 0` ("never edited"), so on a new phone the server's copy wins over it.
   */
  async get(id: DayTypeId): Promise<DayType> {
    return db.transaction('rw', db.dayTypes, async () => {
      const existing = await db.dayTypes.get(id)
      if (existing) return existing
      const seeded: DayType = { id, targets: { ...DEFAULT_TARGETS[id] }, mealIds: [], updatedAt: 0 }
      await db.dayTypes.add(seeded)
      return seeded
    })
  },

  /**
   * Saves an edit. Today's log follows its day type's targets until the day is over, so it takes
   * the new ones in the same transaction: a touched day as a real edit (new stamp, so it syncs),
   * an untouched one keeping its stamp (0 stays 0), so a server copy of the day still wins.
   */
  async put(d: DayType): Promise<void> {
    await db.transaction('rw', [db.dayTypes, db.dayLogs], async () => {
      await db.dayTypes.put({ ...d, updatedAt: stamp(await db.dayTypes.get(d.id)) })
      const today = await db.dayLogs.get(localDate())
      if (!today || today.dayType !== d.id || today.deletedAt !== undefined) return
      if (JSON.stringify(today.targets) === JSON.stringify(d.targets)) return
      const updatedAt = today.touched ? stamp(today) : today.updatedAt
      await db.dayLogs.put({ ...today, targets: { ...d.targets }, updatedAt })
    })
  },
}
