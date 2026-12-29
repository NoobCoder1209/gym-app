/**
 * Ask the browser to keep IndexedDB data instead of evicting it under storage
 * pressure. Safe to call when the Storage API is missing (older iOS).
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
    if (await navigator.storage.persisted?.()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
