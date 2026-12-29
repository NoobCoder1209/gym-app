import { newId } from '../core/id'
import type { Meal } from '../core/types'
import { db } from './db'

export type MealInput = Omit<Meal, 'id' | 'updatedAt'> & { id?: string }

export const mealsRepo = {
  async put(input: MealInput): Promise<Meal> {
    const meal: Meal = { ...input, id: input.id ?? newId(), updatedAt: Date.now() }
    await db.meals.put(meal)
    return meal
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
      await db.meals.update(id, { deletedAt: now, updatedAt: now })
      const own = (await db.foods.toArray()).filter((f) => f.mealId === id && f.deletedAt === undefined)
      for (const f of own) await db.foods.update(f.id, { deletedAt: now, updatedAt: now })
      const dayTypes = await db.dayTypes.toArray()
      for (const d of dayTypes) {
        if (d.mealIds.includes(id)) {
          await db.dayTypes.put({ ...d, mealIds: d.mealIds.filter((m) => m !== id), updatedAt: now })
        }
      }
    })
  },
}
