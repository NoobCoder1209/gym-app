import type { DayLog, LogEntry, Nutrients } from './types'

const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const satisfies readonly (keyof Nutrients)[]

export const ZERO: Nutrients = Object.freeze({ kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 })

function map(f: (k: keyof Nutrients) => number): Nutrients {
  return { kcal: f('kcal'), protein: f('protein'), carbs: f('carbs'), fat: f('fat'), fibre: f('fibre') }
}

/** Nutrients in `grams` of a food given its per-100 g values. */
export function nutrientsFor(per100: Nutrients, grams: number): Nutrients {
  return map((k) => (per100[k] * grams) / 100)
}

export function sumNutrients(list: Nutrients[]): Nutrients {
  const total = { ...ZERO }
  for (const n of list) for (const k of KEYS) total[k] += n[k]
  return total
}

export function entryTotals(e: LogEntry): Nutrients {
  return sumNutrients(e.items.map((i) => nutrientsFor(i.per100, i.grams)))
}

const isEaten = (e: LogEntry) => e.ticked || !e.planned

/**
 * `eaten`: ticked planned entries plus ad-hoc entries (ad-hoc food counts immediately).
 * `planned`: everything on the day, i.e. the total if every planned meal gets eaten.
 */
export function dayTotals(log: DayLog): { eaten: Nutrients; planned: Nutrients } {
  const totals = log.entries.map((e) => ({ e, t: entryTotals(e) }))
  return {
    eaten: sumNutrients(totals.filter(({ e }) => isEaten(e)).map(({ t }) => t)),
    planned: sumNutrients(totals.map(({ t }) => t)),
  }
}

/** Splits target minus eaten into non-negative `left` and `over`, so the UI never shows a negative "left". */
export function remaining(targets: Nutrients, eaten: Nutrients): { left: Nutrients; over: Nutrients } {
  return {
    left: map((k) => Math.max(0, targets[k] - eaten[k])),
    over: map((k) => Math.max(0, eaten[k] - targets[k])),
  }
}

/** Largest whole-gram portion that fits `kcalLeft`. 0 when nothing is left; Infinity for a zero-kcal food. */
export function maxGramsThatFit(per100: Nutrients, kcalLeft: number): number {
  if (kcalLeft <= 0) return 0
  if (per100.kcal <= 0) return Infinity
  return Math.floor((kcalLeft * 100) / per100.kcal)
}

/** kcal implied by the macros, using EU label factors: 4 per g protein and carbs, 9 fat, 2 fibre. */
export function kcalFromMacros(m: Pick<Nutrients, 'protein' | 'carbs' | 'fat' | 'fibre'>): number {
  return m.protein * 4 + m.carbs * 4 + m.fat * 9 + m.fibre * 2
}
