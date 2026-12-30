/**
 * Local writes -> "something to push". The database hooks call `notifyLocalChange`; the sync
 * scheduler listens. Kept free of Supabase imports so the database layer can use it.
 */

/** Marks a Dexie transaction as written by sync, so its writes don't schedule another push. */
export const SYNC_SOURCE = 'sync'

const listeners = new Set<() => void>()

export function onLocalChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function notifyLocalChange(): void {
  for (const l of listeners) l()
}
