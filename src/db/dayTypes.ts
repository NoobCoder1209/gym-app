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

  async put(d: DayType): Promise<void> {
    await db.transaction('rw', db.dayTypes, async () => {
      await db.dayTypes.put({ ...d, updatedAt: stamp(await db.dayTypes.get(d.id)) })
    })
  },
}
