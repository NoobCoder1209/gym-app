const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

/** Whole number with thousands separators, e.g. 1420 -> "1,420". */
export function formatInt(n: number): string {
  return int.format(Math.round(n) || 0)
}

/** Portion amount with at most one decimal, e.g. 12.5 -> "12.5", 1500 -> "1,500". */
export function formatAmount(n: number): string {
  return oneDecimal.format(Math.round(n * 10) / 10 || 0)
}
