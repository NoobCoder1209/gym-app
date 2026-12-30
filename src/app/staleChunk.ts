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

/** A second failure within this window means the chunk is really broken: don't loop. */
const LOOP_WINDOW_MS = 30_000

/**
 * Reloads unless it already did so in the last 30 seconds. Home-screen apps keep one session
 * for days, so an older recovery must not block the next one. Returns whether it reloaded.
 */
export function reloadOnce(reload: () => void = () => window.location.reload(), now: number = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY))
    if (last && now - last < LOOP_WINDOW_MS) return false
    sessionStorage.setItem(KEY, String(now))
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
