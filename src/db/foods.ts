import { newId } from '../core/id'
import { normalizeBarcode } from '../core/off'
import type { Food } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

export type FoodInput = Omit<Food, 'id' | 'updatedAt'> & { id?: string }

/** In the library: not deleted, and not the hidden food behind a typed-totals meal. */
const live = (f: Food) => f.deletedAt === undefined && f.mealId === undefined

export const foodsRepo = {
  async put(input: FoodInput): Promise<Food> {
    return db.transaction('rw', db.foods, async () => {
      const id = input.id ?? newId()
      const existing = input.id ? await db.foods.get(id) : undefined
      const food: Food = { ...input, id, updatedAt: stamp(existing) }
      const code = input.barcode?.trim()
      if (code) food.barcode = normalizeBarcode(code)
      else delete food.barcode
      await db.foods.put(food)
      return food
    })
  },

  /** Returns the record even when soft-deleted. */
  get(id: string): Promise<Food | undefined> {
    return db.foods.get(id)
  },

  /** Looks up by the normalised code, so UPC-A and its EAN-13 form match. */
  async byBarcode(code: string): Promise<Food | undefined> {
    if (!code.trim()) return undefined
    const matches = await db.foods.where('barcode').equals(normalizeBarcode(code)).toArray()
    return matches.find(live)
  },

  /** Case-insensitive substring match on the English and the original name. */
  async search(q: string): Promise<Food[]> {
    const needle = q.trim().toLocaleLowerCase()
    const foods = await foodsRepo.all()
    if (!needle) return foods
    return foods.filter(
      (f) =>
        f.name.toLocaleLowerCase().includes(needle) ||
        (f.nameOriginal?.toLocaleLowerCase().includes(needle) ?? false),
    )
  },

  /** Soft delete: kept for sync and history, hidden from lists. */
  async remove(id: string): Promise<void> {
    await db.transaction('rw', db.foods, async () => {
      const existing = await db.foods.get(id)
      if (!existing) return
      await db.foods.put({ ...existing, deletedAt: Date.now(), updatedAt: stamp(existing) })
    })
  },

  async all(): Promise<Food[]> {
    return (await db.foods.toArray()).filter(live)
  },
}
