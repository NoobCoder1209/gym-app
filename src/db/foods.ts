import { newId } from '../core/id'
import type { Food } from '../core/types'
import { db } from './db'

export type FoodInput = Omit<Food, 'id' | 'updatedAt'> & { id?: string }

const live = (f: Food) => f.deletedAt === undefined

export const foodsRepo = {
  async put(input: FoodInput): Promise<Food> {
    const food: Food = { ...input, id: input.id ?? newId(), updatedAt: Date.now() }
    await db.foods.put(food)
    return food
  },

  /** Returns the record even when soft-deleted. */
  get(id: string): Promise<Food | undefined> {
    return db.foods.get(id)
  },

  async byBarcode(code: string): Promise<Food | undefined> {
    const matches = await db.foods.where('barcode').equals(code).toArray()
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

  async all(): Promise<Food[]> {
    return (await db.foods.toArray()).filter(live)
  },
}
