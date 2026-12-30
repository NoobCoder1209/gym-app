import type { DayType, DayTypeId, Nutrients } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

/**
 * Starting targets; the owner edits them under Plan > Day types. kcal matches the macros
 * (4 kcal/g protein and carbs, 9 fat, 2 fibre), so Today, Plan and the editor agree.
 */
export const DEFAULT_TARGETS: Record<DayTypeId, Nutrients> = {
  training: { kcal: 2450, protein: 160, carbs: 280, fat: 70, fibre: 30 },
  rest: { kcal: 2150, protein: 160, carbs: 205, fat: 70, fibre: 30 },
}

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
