import { formatInt } from '../../core/format'
import type { Food } from '../../core/types'

/** "389 / 100 g" style summary of a food. */
export function per100Label(f: Food): string {
  return `${formatInt(f.per100.kcal)} / 100 ${f.per}`
}

export function foodName(f: Pick<Food, 'name' | 'nameOriginal'>): string {
  return f.name || f.nameOriginal || 'Unnamed food'
}
