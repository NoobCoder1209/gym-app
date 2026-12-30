/**
 * Tells open screens which records a sync just wrote (`kind:id` keys), so they reload instead of
 * saving a stale copy over the newer one.
 */
const listeners = new Set<(keys: string[]) => void>()

export function onRemoteChanges(listener: (keys: string[]) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function emitRemoteChanges(keys: string[]): void {
  if (keys.length === 0) return
  for (const l of listeners) l(keys)
}
