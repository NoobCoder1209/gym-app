import { newId } from '../core/id'
import type { Meal } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

export type MealInput = Omit<Meal, 'id' | 'updatedAt'> & { id?: string }

export const mealsRepo = {
  async put(input: MealInput): Promise<Meal> {
    return db.transaction('rw', db.meals, async () => {
      const id = input.id ?? newId()
      const existing = input.id ? await db.meals.get(id) : undefined
      const meal: Meal = { ...input, id, updatedAt: stamp(existing) }
      await db.meals.put(meal)
      return meal
    })
  },

  /** Returns the record even when soft-deleted. */
  get(id: string): Promise<Meal | undefined> {
    return db.meals.get(id)
  },

  async all(): Promise<Meal[]> {
    return (await db.meals.toArray()).filter((m) => m.deletedAt === undefined)
  },

  /**
   * Soft-deletes the meal, removes it from every day type's default meals, and soft-deletes the
   * hidden food behind a typed-totals meal.
   */
  async remove(id: string): Promise<void> {
    await db.transaction('rw', db.meals, db.dayTypes, db.foods, async () => {
      const now = Date.now()
      const meal = await db.meals.get(id)
      if (meal) await db.meals.put({ ...meal, deletedAt: now, updatedAt: stamp(meal, now) })
      const own = (await db.foods.toArray()).filter((f) => f.mealId === id && f.deletedAt === undefined)
      for (const f of own) await db.foods.put({ ...f, deletedAt: now, updatedAt: stamp(f, now) })
      const dayTypes = await db.dayTypes.toArray()
      for (const d of dayTypes) {
        if (d.mealIds.includes(id)) {
          await db.dayTypes.put({ ...d, mealIds: d.mealIds.filter((m) => m !== id), updatedAt: stamp(d, now) })
        }
      }
    })
  },
}
