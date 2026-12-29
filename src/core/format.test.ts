import { describe, expect, it } from 'vitest'
import { formatAmount, formatInt } from './format'

describe('formatInt', () => {
  it('rounds to a whole number with thousands separators', () => {
    expect(formatInt(1420)).toBe('1,420')
    expect(formatInt(-0.3)).toBe('0')
    expect(formatInt(2400)).toBe('2,400')
    expect(formatInt(507.5)).toBe('508')
    expect(formatInt(0)).toBe('0')
  })
})

describe('formatAmount', () => {
  it('keeps one decimal for portions', () => {
    expect(formatAmount(12.5)).toBe('12.5')
    expect(formatAmount(1500)).toBe('1,500')
    expect(formatAmount(40.04)).toBe('40')
  })
})
