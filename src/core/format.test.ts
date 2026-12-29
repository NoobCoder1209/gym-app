import { describe, expect, it } from 'vitest'
import { formatInt } from './format'

describe('formatInt', () => {
  it('rounds to a whole number with thousands separators', () => {
    expect(formatInt(1420)).toBe('1,420')
    expect(formatInt(-0.3)).toBe('0')
    expect(formatInt(2400)).toBe('2,400')
    expect(formatInt(507.5)).toBe('508')
    expect(formatInt(0)).toBe('0')
  })
})
