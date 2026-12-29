import { nutrientsFor, sumNutrients } from './nutrition'
import type { Food, MealItem, Nutrients } from './types'

/** Totals of a meal's items. Items whose food is missing are skipped. */
export function mealTotals(items: MealItem[], foods: Map<string, Food>): Nutrients {
  return sumNutrients(
    items.flatMap((i) => {
      const f = foods.get(i.foodId)
      return f ? [nutrientsFor(f.per100, i.grams)] : []
    }),
  )
}

/** Default portion of a food: its `serving` unit, else 100 g. */
export function defaultGrams(food: Pick<Food, 'units'>): number {
  return food.units.find((u) => u.label.toLowerCase() === 'serving')?.grams ?? 100
}
