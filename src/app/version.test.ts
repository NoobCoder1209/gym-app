import { describe, expect, it } from 'vitest'
import { describeBuild } from './version'

describe('describeBuild', () => {
  it('shows the short version and the local build time', () => {
    expect(describeBuild('v0.2.0', '2026-12-30T08:05:00.000Z', 'UTC')).toBe('Version 0.2.0, built 30 Dec 2026, 08:05')
    expect(describeBuild('v0.2.0-dev', '2026-12-30T08:05:00.000Z', 'UTC')).toBe('Version 0.2.0-dev, built 30 Dec 2026, 08:05')
  })

  it('handles a missing build time', () => {
    expect(describeBuild('dev', 'not a date')).toBe('Version dev')
    expect(describeBuild('v1.0.0', 'not a date')).toBe('Version 1.0.0')
  })
})
