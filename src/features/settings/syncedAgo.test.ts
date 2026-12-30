import { describe, expect, it } from 'vitest'
import { syncedAgo } from './syncedAgo'

describe('syncedAgo', () => {
  it('says how long ago, then the date', () => {
    const now = Date.UTC(2026, 11, 30, 12, 0)
    expect(syncedAgo(now - 20_000, now)).toBe('just now')
    expect(syncedAgo(now - 2 * 60_000, now)).toBe('2 min ago')
    expect(syncedAgo(now - 3 * 3_600_000, now)).toBe('3 h ago')
    expect(syncedAgo(now - 3 * 86_400_000, now)).toMatch(/27 Dec/)
  })
})
