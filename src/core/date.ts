const pad = (n: number) => String(n).padStart(2, '0')

/** `YYYY-MM-DD` of `d` in local time. The day boundary is local midnight. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
