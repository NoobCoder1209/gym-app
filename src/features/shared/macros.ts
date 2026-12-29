import type { Nutrients } from '../../core/types'

export type MacroKey = Exclude<keyof Nutrients, 'kcal'>

/** Fixed macro colours, used everywhere. `kcalPerGram` sizes the stacked bars. */
export const MACROS: { key: MacroKey; label: string; color: string; kcalPerGram: number }[] = [
  { key: 'protein', label: 'Protein', color: '#f43f5e', kcalPerGram: 4 },
  { key: 'carbs', label: 'Carbs', color: '#f59e0b', kcalPerGram: 4 },
  { key: 'fat', label: 'Fat', color: '#a855f7', kcalPerGram: 9 },
  { key: 'fibre', label: 'Fibre', color: '#22c55e', kcalPerGram: 2 },
]
