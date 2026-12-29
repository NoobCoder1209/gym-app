import type { Food, Nutrients } from '../core/types'
import { foodsRepo } from '../db/foods'

export const nutrients = (kcal: number, protein = 0, carbs = 0, fat = 0, fibre = 0): Nutrients => ({
  kcal,
  protein,
  carbs,
  fat,
  fibre,
})

export function seedFood(name: string, per100: Nutrients, extra: Partial<Food> = {}): Promise<Food> {
  return foodsRepo.put({ name, per100, per: 'g', units: [], source: 'manual', ...extra })
}
