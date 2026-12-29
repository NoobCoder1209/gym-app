import { parseNutrient } from '../../core/amount'
import { kcalFromMacros } from '../../core/nutrition'
import type { Nutrients } from '../../core/types'

const MACRO_KEYS = ['protein', 'carbs', 'fat', 'fibre'] as const

/**
 * kcal implied by typed macro fields of a food or a meal's typed totals, as text for the kcal
 * field ('' when the macros add up to nothing), or null when a macro does not parse.
 *
 * An empty macro counts as 0 here: a label often leaves out fibre, and "no fat" is a real value
 * for a food. Day targets are different: an empty target is invalid there, because a target
 * has to be set on purpose (see DayTypeEditor).
 */
export function kcalTextFromMacros(values: Record<keyof Nutrients, string>, decimals: 0 | 1): string | null {
  const macros = MACRO_KEYS.map((k) => (values[k].trim() === '' ? 0 : parseNutrient(values[k])))
  if (macros.some((n) => n === null)) return null
  const [protein, carbs, fat, fibre] = macros as number[]
  const f = decimals === 1 ? 10 : 1
  const kcal = Math.round(kcalFromMacros({ protein, carbs, fat, fibre }) * f) / f
  return kcal > 0 ? String(kcal) : ''
}
