// Digits with at most one decimal separator; a comma is accepted as the separator ("12,5").
const NUMBER = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/

function parseDecimal(input: string): number | null {
  const s = input.trim()
  if (!NUMBER.test(s)) return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Parses a portion amount. Must be > 0; returns null for anything else, never NaN. */
export function parseAmount(input: string): number | null {
  const n = parseDecimal(input)
  return n !== null && n > 0 ? n : null
}

/** Parses a nutrient value. Must be >= 0 (0 g fibre is valid); returns null for anything else. */
export function parseNutrient(input: string): number | null {
  const n = parseDecimal(input)
  return n !== null && n >= 0 ? n : null
}
