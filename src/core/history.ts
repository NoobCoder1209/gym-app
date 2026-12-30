import { formatInt } from './format'
import { dayTotals } from './nutrition'
import { weekdayIndex } from './training'
import type { DayLog, DayTypeId, Nutrients } from './types'

/** How close a day got to its calorie target. `none`: nothing eaten (or no day); `future`: after today. */
export type Band = 'on' | 'under' | 'over' | 'none' | 'future'

export type DaySummary = {
  date: string
  band: Band
  eaten: Nutrients
  /** The day's targets. Absent when there is no day. */
  targets?: Nutrients
  /** At least one exercise done. */
  trained: boolean
  session?: { name: string; done: number; total: number }
  /** The day's type. Absent when there is no day. */
  dayType?: DayTypeId
  isToday: boolean
}

const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }

/**
 * The band, on whole kcal (as the screen shows them): on target from 90% to 105% of the target,
 * under below, over above. A target of 0 with anything eaten is over, so nothing divides by zero.
 */
function bandFor(eaten: number, target: number): Band {
  const e = Math.round(eaten)
  const t = Math.round(target)
  if (e === 0) return 'none'
  if (t <= 0) return 'over'
  if (e * 100 < 90 * t) return 'under'
  if (e * 100 > 105 * t) return 'over'
  return 'on'
}

/**
 * One day of history. Past days use their own targets snapshot, or `fallback` (the current
 * day-type targets) for days logged before snapshots. Today always uses `fallback`, the live
 * targets, so it matches the Today screen. A deleted log counts as no day.
 */
export function daySummary(
  log: DayLog | undefined,
  fallback: Record<DayTypeId, Nutrients>,
  date: string,
  today: string,
): DaySummary {
  const isToday = date === today
  const day = log && log.deletedAt === undefined ? log : undefined
  if (!day) return { date, band: date > today ? 'future' : 'none', eaten: { ...ZERO }, trained: false, isToday }
  const eaten = dayTotals(day).eaten
  const targets = isToday ? fallback[day.dayType] : (day.targets ?? fallback[day.dayType])
  const s = day.session
  const done = s ? s.exercises.filter((e) => e.done).length : 0
  return {
    date,
    band: date > today ? 'future' : bandFor(eaten.kcal, targets.kcal),
    eaten,
    targets,
    trained: done > 0,
    ...(s ? { session: { name: s.name, done, total: s.exercises.length } } : {}),
    dayType: day.dayType,
    isToday,
  }
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/** "30 December", from the date's own parts (no time zone can shift it). */
export function formatDayMonth(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return dayMonth.format(new Date(Date.UTC(y, m - 1, d)))
}

export const BAND_WORDS: Record<Exclude<Band, 'future'>, string> = {
  on: 'on target',
  under: 'under',
  over: 'over',
  none: 'not logged',
}

/** The accessible name of a day cell, e.g. "30 December, 2,380 of 2,450 kcal, on target, trained". */
export function dayLabel(s: DaySummary): string {
  const day = formatDayMonth(s.date)
  if (s.band === 'future') return `${day}, upcoming`
  const trained = s.trained ? ', trained' : ''
  if (s.band === 'none' || !s.targets) return `${day}, not logged${trained}`
  const kcal = `${formatInt(s.eaten.kcal)} of ${formatInt(s.targets.kcal)} kcal`
  return `${day}, ${s.isToday ? 'so far ' : ''}${kcal}, ${BAND_WORDS[s.band]}${trained}`
}

const pad = (n: number) => String(n).padStart(2, '0')

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

/** First and last date of a month (1-based), as `YYYY-MM-DD`. */
export function monthBounds(year: number, month: number): [string, string] {
  const mm = `${year}-${pad(month)}`
  return [`${mm}-01`, `${mm}-${pad(daysIn(year, month))}`]
}

/**
 * A month (1-based) as Monday-first weeks: `null` for the blanks before the 1st and after the
 * last day, so the length is a multiple of 7.
 */
export function monthGrid(year: number, month: number): (string | null)[] {
  const mm = `${year}-${pad(month)}`
  const lead = weekdayIndex(`${mm}-01`)
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= daysIn(year, month); d++) cells.push(`${mm}-${pad(d)}`)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}
