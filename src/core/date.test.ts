import { describe, expect, it } from 'vitest'
import { localDate } from './date'

describe('localDate', () => {
  it('formats the local calendar date as YYYY-MM-DD', () => {
    expect(localDate(new Date(2026, 11, 30, 23, 59))).toBe('2026-12-30')
    expect(localDate(new Date(2026, 0, 5, 0, 0))).toBe('2026-01-05')
  })
})
