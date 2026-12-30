import type { DayTypeId, Nutrients } from './types'

/**
 * Starting targets; the owner edits them under Plan > Day types. kcal matches the macros
 * (4 kcal/g protein and carbs, 9 fat, 2 fibre), so Today, Plan and the editor agree.
 */
export const DEFAULT_TARGETS: Record<DayTypeId, Nutrients> = {
  training: { kcal: 2450, protein: 160, carbs: 280, fat: 70, fibre: 30 },
  rest: { kcal: 2150, protein: 160, carbs: 205, fat: 70, fibre: 30 },
}
