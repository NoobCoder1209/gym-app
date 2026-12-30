import { DEFAULT_TARGETS } from '../core/defaults'
import type { DayType, DayTypeId } from '../core/types'
import { db } from './db'
import { followTodayTargets } from './followToday'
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
   * Saves an edit. Today's log takes the new targets in the same transaction
   * (`followTodayTargets`): a touched day as a real edit with a new stamp; an untouched one keeps
   * its stored stamp, which is 0 for a day the app built but may be a real stamp (from a sync or a
   * restore), and stays untouched. Same targets (only the meals changed): today is not written.
   */
  async put(d: DayType): Promise<void> {
    await db.transaction('rw', [db.dayTypes, db.dayLogs], async () => {
      await db.dayTypes.put({ ...d, updatedAt: stamp(await db.dayTypes.get(d.id)) })
      await followTodayTargets(d)
    })
  },
}
