/**
 * `updatedAt` for a write that replaces `existing`: now, but always later than the version the
 * edit was based on. Another device's clock may be ahead; without this, an edit made here could
 * lose to the very copy it changed (sync is last-write-wins on `updatedAt`).
 */
export function stamp(existing?: { updatedAt: number } | null, now: number = Date.now()): number {
  return Math.max(now, (existing?.updatedAt ?? 0) + 1)
}
