import { describe, expect, it } from 'vitest'
import { describeBuild } from './version'

describe('describeBuild', () => {
  it('shows the short version and the local build time', () => {
    expect(describeBuild('3740704', '2026-12-30T08:05:00.000Z', 'UTC')).toBe('Version 3740704, built 30 Dec 2026, 08:05')
  })

  it('handles a missing build time', () => {
    expect(describeBuild('dev', 'not a date')).toBe('Version dev')
  })
})
