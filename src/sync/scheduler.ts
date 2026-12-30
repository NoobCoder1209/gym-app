import { getSession, subscribeSession, type SessionStatus } from './auth'
import { withKeepalive } from './client'
import { appSync, type SyncResult } from './engine'
import { onLocalChange } from './signal'

const DEBOUNCE_MS = 2_000
const RESUME_EVERY_MS = 30_000

type Deps = {
  /** A full sync (pull, then push). */
  sync: () => Promise<SyncResult>
  /** Push only, as fast as possible, for when the app is about to be frozen. */
  pushNow: () => Promise<unknown>
  status: () => SessionStatus
  subscribeStatus: (listener: () => void) => () => void
}

type Engine = { syncNow: (opts?: { pushOnly?: boolean }) => Promise<SyncResult> }

/** The scheduler's wiring to an engine: exported so it can be tested against a fake server. */
export function appSyncDeps(engine: Engine = appSync, keepalive: typeof withKeepalive = withKeepalive): Deps {
  return {
    sync: () => engine.syncNow(),
    // keepalive lets the request finish after iOS freezes the hidden app.
    pushNow: () => keepalive(() => engine.syncNow({ pushOnly: true })),
    status: () => getSession().status,
    subscribeStatus: subscribeSession,
  }
}

let request: () => void = () => {}

/** Asks for a sync soon: 2 s after the last call, so a burst of edits makes one sync. */
export function requestSync(): void {
  request()
}

/**
 * Starts background sync. It syncs on start, after sign-in, when the app comes back into view
 * (at most every 30 s), when the network returns, and 2 s after the last local write. When the
 * app is hidden or the page goes away it pushes at once. Nothing runs unless signed in.
 * Returns a function that stops it.
 */
export function startSync(deps: Deps = appSyncDeps()): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastResume = Date.now()
  const active = () => deps.status() === 'signed_in'

  const run = () => {
    if (timer) clearTimeout(timer)
    timer = undefined
    if (active()) void deps.sync()
  }

  const debounced = () => {
    if (!active()) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(run, DEBOUNCE_MS)
  }

  const onVisibility = () => {
    if (!active()) return
    if (document.visibilityState === 'hidden') {
      void deps.pushNow()
      return
    }
    if (Date.now() - lastResume < RESUME_EVERY_MS) return
    lastResume = Date.now()
    run()
  }
  const onPageHide = () => active() && void deps.pushNow()

  let was = deps.status()
  const offStatus = deps.subscribeStatus(() => {
    const now = deps.status()
    if (now === 'signed_in' && was !== 'signed_in') run()
    was = now
  })
  const offLocal = onLocalChange(debounced)
  request = debounced
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('online', run)

  run()

  return () => {
    if (timer) clearTimeout(timer)
    offStatus()
    offLocal()
    request = () => {}
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('online', run)
  }
}
