import { describe, expect, it } from 'vitest'
import { dayLabel, daySummary, monthBounds, monthGrid, type DaySummary } from './history'
import type { DayLog, DayTypeId, LogEntry, Nutrients } from './types'

const n = (kcal: number, protein = 0, carbs = 0, fat = 0, fibre = 0): Nutrients => ({ kcal, protein, carbs, fat, fibre })

const TODAY = '2026-12-30'
const fallback: Record<DayTypeId, Nutrients> = { training: n(2450, 160, 280, 70, 30), rest: n(2150, 150, 220, 70, 30) }

/** One eaten (extra) entry worth `grams` of a food with `per100`. */
const eaten = (per100: Nutrients, grams = 100, extra: Partial<LogEntry> = {}): LogEntry => ({
  id: `e${grams}`,
  name: 'Food',
  planned: false,
  ticked: false,
  items: [{ itemId: `i${grams}`, foodId: 'f', foodName: 'Food', grams, per100 }],
  ...extra,
})

const log = (date: string, entries: LogEntry[], extra: Partial<DayLog> = {}): DayLog => ({
  date,
  dayType: 'training',
  entries,
  updatedAt: 1,
  ...extra,
})

const band = (kcal: number, target = 1000) =>
  daySummary(log('2026-12-10', [eaten(n(kcal))], { targets: n(target) }), fallback, '2026-12-10', TODAY).band

describe('daySummary bands', () => {
  it('splits under, on target and over at 90% and 105%', () => {
    expect(band(899)).toBe('under')
    expect(band(900)).toBe('on')
    expect(band(1050)).toBe('on')
    expect(band(1051)).toBe('over')
  })

  it('compares whole kcal, so fractional per-100 values hit exactly 90% and 105%', () => {
    // 2205.4 rounds to 2205, which is exactly 90% of 2450.
    const at90 = log('2026-12-10', [eaten(n(1102.7), 200)], { targets: n(2450.2) })
    expect(daySummary(at90, fallback, '2026-12-10', TODAY).band).toBe('on')
    // 2572.6 rounds to 2573 > 105% of 2450 (2572.5).
    const above105 = log('2026-12-10', [eaten(n(1286.3), 200)], { targets: n(2450) })
    expect(daySummary(above105, fallback, '2026-12-10', TODAY).band).toBe('over')
    // 2572.4 rounds to 2572, inside 105%.
    const at105 = log('2026-12-10', [eaten(n(1286.2), 200)], { targets: n(2450) })
    expect(daySummary(at105, fallback, '2026-12-10', TODAY).band).toBe('on')
  })

  it('a day with only planned, unticked meals is not logged, not under', () => {
    const planned = log('2026-12-10', [eaten(n(500), 100, { planned: true, ticked: false })])
    const s = daySummary(planned, fallback, '2026-12-10', TODAY)
    expect(s.band).toBe('none')
    expect(s.eaten.kcal).toBe(0)
  })

  it('a missing or deleted log is not logged, and has no targets', () => {
    const missing = daySummary(undefined, fallback, '2026-12-10', TODAY)
    expect(missing.band).toBe('none')
    expect(missing.targets).toBeUndefined()
    const deleted = daySummary(log('2026-12-10', [eaten(n(2400))], { deletedAt: 5 }), fallback, '2026-12-10', TODAY)
    expect(deleted.band).toBe('none')
    expect(deleted.eaten.kcal).toBe(0)
    expect(deleted.targets).toBeUndefined()
  })

  it('a day after today is upcoming, whatever its log says', () => {
    expect(daySummary(log('2026-12-31', [eaten(n(2400))]), fallback, '2026-12-31', TODAY).band).toBe('future')
    expect(daySummary(undefined, fallback, '2027-01-01', TODAY).band).toBe('future')
  })

  it('a target of 0: nothing eaten is not logged, anything eaten is over, never a division by zero', () => {
    expect(daySummary(log('2026-12-10', [], { targets: n(0) }), fallback, '2026-12-10', TODAY).band).toBe('none')
    expect(band(1, 0)).toBe('over')
  })
})

describe('daySummary targets', () => {
  it('a past day keeps its snapshot after the targets changed; one without a snapshot uses the current ones', () => {
    const before = log('2026-12-10', [eaten(n(2000))], { targets: n(2000) })
    const old = log('2026-12-11', [eaten(n(2000))])
    const nowTargets = { ...fallback, training: n(2400) }
    expect(daySummary(before, nowTargets, '2026-12-10', TODAY)).toMatchObject({ band: 'on', targets: n(2000) })
    // No snapshot: 2000 of the current 2400 is under.
    expect(daySummary(old, nowTargets, '2026-12-11', TODAY)).toMatchObject({ band: 'under', targets: n(2400) })
  })

  it('uses the rest targets for a rest day without a snapshot', () => {
    expect(daySummary(log('2026-12-10', [], { dayType: 'rest' }), fallback, '2026-12-10', TODAY).targets).toEqual(fallback.rest)
  })

  it('today uses the live day-type targets, not the snapshot, and is marked as today', () => {
    const today = log(TODAY, [eaten(n(1200))], { targets: n(9999) })
    expect(daySummary(today, fallback, TODAY, TODAY)).toMatchObject({ isToday: true, targets: fallback.training, band: 'under' })
  })
})

describe('daySummary training', () => {
  const session = (done: boolean[]) => ({
    sessionId: 's',
    name: 'Back',
    exercises: done.map((d, i) => ({ id: `x${i}`, name: `X${i}`, sets: 3, reps: 10, done: d })),
  })

  it('trained needs at least one exercise done', () => {
    expect(daySummary(log('2026-12-10', [], { session: session([false, false]) }), fallback, '2026-12-10', TODAY).trained).toBe(false)
    const s = daySummary(log('2026-12-10', [], { session: session([true, false, true]) }), fallback, '2026-12-10', TODAY)
    expect(s.trained).toBe(true)
    expect(s.session).toEqual({ name: 'Back', done: 2, total: 3 })
  })

  it('carries the day type, for "Training" or "Rest" on a day without a session', () => {
    expect(daySummary(log('2026-12-10', [], { dayType: 'rest' }), fallback, '2026-12-10', TODAY).dayType).toBe('rest')
    expect(daySummary(undefined, fallback, '2026-12-10', TODAY).dayType).toBeUndefined()
  })
})

describe('dayLabel', () => {
  const base: DaySummary = { date: '2026-12-30', band: 'on', eaten: n(2380), targets: n(2450), trained: true, isToday: false }

  it('reads the day, the kcal, the band in words and the training', () => {
    expect(dayLabel(base)).toBe('30 December, 2,380 of 2,450 kcal, on target, trained')
    expect(dayLabel({ ...base, date: '2026-12-12', band: 'none', eaten: n(0), trained: false })).toBe('12 December, not logged')
    expect(dayLabel({ ...base, date: '2026-12-31', band: 'future', trained: false })).toBe('31 December, upcoming')
    expect(dayLabel({ ...base, band: 'under', eaten: n(1200), trained: false, isToday: true })).toBe(
      '30 December, so far 1,200 of 2,450 kcal, under',
    )
    expect(dayLabel({ ...base, band: 'over', trained: false })).toBe('30 December, 2,380 of 2,450 kcal, over')
  })
})

describe('monthGrid', () => {
  const lead = (cells: (string | null)[]) => cells.findIndex((c) => c !== null)
  const days = (cells: (string | null)[]) => cells.filter((c) => c !== null)

  it('February 2027 starts on a Monday: no leading blanks, 28 days, 1-based month', () => {
    const g = monthGrid(2027, 2)
    expect(lead(g)).toBe(0)
    expect(days(g)).toHaveLength(28)
    expect(days(g)[0]).toBe('2027-02-01')
    expect(days(g).at(-1)).toBe('2027-02-28')
    expect(g).toHaveLength(28)
  })

  it('March 2026 starts on a Sunday: 6 leading blanks, and 31 days take 42 cells', () => {
    const g = monthGrid(2026, 3)
    expect(lead(g)).toBe(6)
    expect(days(g)).toHaveLength(31)
    expect(g).toHaveLength(42)
  })

  it('leap years, 30-day months, and the year end', () => {
    expect(days(monthGrid(2028, 2))).toHaveLength(29)
    expect(days(monthGrid(2026, 4))).toHaveLength(30)
    const dec = monthGrid(2026, 12)
    expect(lead(dec)).toBe(1) // 1 December 2026 is a Tuesday
    expect(days(dec).at(-1)).toBe('2026-12-31')
    const jan = monthGrid(2027, 1)
    expect(lead(jan)).toBe(4) // 1 January 2027 is a Friday
    expect(days(jan)[0]).toBe('2027-01-01')
  })

  it('always fills whole weeks', () => {
    for (let m = 1; m <= 12; m++) expect(monthGrid(2026, m).length % 7).toBe(0)
  })
})

describe('monthBounds', () => {
  it('first and last date of a month', () => {
    expect(monthBounds(2026, 12)).toEqual(['2026-12-01', '2026-12-31'])
    expect(monthBounds(2028, 2)).toEqual(['2028-02-01', '2028-02-29'])
  })
})
