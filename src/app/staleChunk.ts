/**
 * After a new version takes over, a page still running the old version can ask for a lazy
 * chunk (the barcode scanner) that no longer exists. A reload fetches the new version. The
 * sessionStorage flag stops a reload loop if the chunk is broken for another reason.
 */
const KEY = 'gym:stale-chunk-reload'

const PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chrome
  /Importing a module script failed/i, // Safari
  /error loading dynamically imported module/i, // Firefox
  /Unable to preload CSS/i, // Vite
]

export function isChunkLoadError(e: unknown): boolean {
  const message = typeof e === 'object' && e !== null && 'message' in e ? String(e.message) : ''
  return PATTERNS.some((p) => p.test(message))
}

/** Reloads unless it already did so in this session. Returns whether it reloaded. */
export function reloadOnce(reload: () => void = () => window.location.reload()): boolean {
  try {
    if (sessionStorage.getItem(KEY)) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    return false // storage unavailable: never risk a loop
  }
  reload()
  return true
}

/** Reloads once when Vite reports a failed chunk preload. Returns a function that removes it. */
export function installStaleChunkReload(reload?: () => void): () => void {
  const onError = () => void reloadOnce(reload)
  window.addEventListener('vite:preloadError', onError)
  return () => window.removeEventListener('vite:preloadError', onError)
}
