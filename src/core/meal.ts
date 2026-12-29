import { nutrientsFor, sumNutrients } from './nutrition'
import type { Food, MealItem, Nutrients } from './types'

/** Totals of a meal's items. Items whose food is missing or deleted are skipped, matching Today. */
export function mealTotals(items: MealItem[], foods: Map<string, Food>): Nutrients {
  return sumNutrients(
    items.flatMap((i) => {
      const f = foods.get(i.foodId)
      return f && f.deletedAt === undefined ? [nutrientsFor(f.per100, i.grams)] : []
    }),
  )
}

/** Smallest portion the app accepts. */
export const MIN_PORTION_GRAMS = 5

/** Default portion of a food: its `serving` unit (at least 5 g), else 100 g. */
export function defaultGrams(food: Pick<Food, 'units'>): number {
  const serving = food.units.find((u) => u.label.toLowerCase() === 'serving')?.grams
  return serving === undefined ? 100 : Math.max(MIN_PORTION_GRAMS, serving)
}
