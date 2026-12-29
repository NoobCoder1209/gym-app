import { describe, expect, it } from 'vitest'
import { parseAmount, parseNutrient } from './amount'

describe('parseAmount (portions, must be > 0)', () => {
  it.each([
    ['12,5', 12.5],
    ['200', 200],
    [' 7.25 ', 7.25],
  ])('parses %j as %d', (input, expected) => {
    expect(parseAmount(input)).toBe(expected)
  })

  it.each(['', '0', '-3', 'abc', '1,2,3', '   ', '1.2.3', '12a', 'Infinity', 'NaN'])(
    'rejects %j',
    (input) => {
      expect(parseAmount(input)).toBeNull()
    },
  )
})

describe('parseNutrient (nutrient values, must be >= 0)', () => {
  it.each([
    ['0', 0],
    ['0,4', 0.4],
    ['389', 389],
    [' 2.7 ', 2.7],
  ])('parses %j as %d', (input, expected) => {
    expect(parseNutrient(input)).toBe(expected)
  })

  it.each(['', '-1', 'abc', '1,2,3'])('rejects %j', (input) => {
    expect(parseNutrient(input)).toBeNull()
  })
})
