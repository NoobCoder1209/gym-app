const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** Whole number with thousands separators, e.g. 1420 -> "1,420". */
export function formatInt(n: number): string {
  return int.format(Math.round(n) || 0)
}
