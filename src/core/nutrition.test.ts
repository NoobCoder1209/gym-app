import { describe, expect, it } from 'vitest'
import { dayTotals, kcalFromMacros, maxGramsThatFit, nutrientsFor, remaining, sumNutrients, ZERO } from './nutrition'
import type { DayLog, LogEntry, Nutrients } from './types'

const n = (kcal: number, rest: Partial<Nutrients> = {}): Nutrients => ({ ...ZERO, kcal, ...rest })

/** An entry with a single 100 g item, so its totals equal `per100`. */
function entry(id: string, kcal: number, planned: boolean, ticked: boolean): LogEntry {
  return {
    id,
    name: id,
    planned,
    ticked,
    items: [{ itemId: `${id}-1`, foodId: `food-${id}`, foodName: id, grams: 100, per100: n(kcal) }],
  }
}

describe('nutrientsFor', () => {
  it('scales per-100 g values to the given grams', () => {
    const r = nutrientsFor({ kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 }, 200)
    expect(r.kcal).toBeCloseTo(260)
    expect(r.protein).toBeCloseTo(5.4)
    expect(r.carbs).toBeCloseTo(56)
    expect(r.fat).toBeCloseTo(0.6)
    expect(r.fibre).toBeCloseTo(0.8)
  })
})

describe('sumNutrients', () => {
  it('adds every field and returns ZERO for an empty list', () => {
    expect(sumNutrients([])).toEqual(ZERO)
    expect(sumNutrients([n(100, { protein: 5 }), n(50, { protein: 2, fibre: 1 })])).toEqual(
      n(150, { protein: 7, fibre: 1 }),
    )
  })
})

describe('dayTotals', () => {
  it('counts ticked planned and ad-hoc entries as eaten, and everything as planned', () => {
    const log: DayLog = {
      date: '2026-12-29',
      dayType: 'training',
      updatedAt: 0,
      entries: [
        entry('breakfast', 520, true, true),
        entry('lunch', 650, true, false),
        entry('snack', 180, false, false),
      ],
    }
    const t = dayTotals(log)
    expect(t.eaten.kcal).toBeCloseTo(700)
    expect(t.planned.kcal).toBeCloseTo(1350)
  })
})

describe('remaining', () => {
  const targets = n(2400, { protein: 160 })

  it('reports over instead of a negative left', () => {
    const r = remaining(targets, n(2520, { protein: 100 }))
    expect(r.left.kcal).toBe(0)
    expect(r.over.kcal).toBe(120)
    expect(r.left.protein).toBe(60)
    expect(r.over.protein).toBe(0)
  })

  it('reports left when under target', () => {
    const r = remaining(targets, n(1420))
    expect(r.left.kcal).toBe(980)
    expect(r.over.kcal).toBe(0)
  })
})

describe('maxGramsThatFit', () => {
  it('returns the largest whole-gram portion that fits', () => {
    expect(maxGramsThatFit(n(400), 980)).toBe(245)
    expect(maxGramsThatFit(n(100), 57)).toBe(57)
  })

  it('returns 0 when nothing is left', () => {
    expect(maxGramsThatFit(n(400), 0)).toBe(0)
    expect(maxGramsThatFit(n(400), -50)).toBe(0)
    expect(maxGramsThatFit(n(0), 0)).toBe(0)
  })

  it('returns Infinity for a zero-kcal food when budget is left', () => {
    expect(maxGramsThatFit(n(0), 980)).toBe(Infinity)
  })
})

describe('kcalFromMacros', () => {
  it('uses 4 kcal/g protein and carbs, 9 fat, 2 fibre (EU labelling)', () => {
    expect(kcalFromMacros({ protein: 160, carbs: 280, fat: 70, fibre: 30 })).toBe(2450)
    expect(kcalFromMacros({ protein: 0, carbs: 0, fat: 0, fibre: 0 })).toBe(0)
  })
})
