import { registerSW } from 'virtual:pwa-register'
import { checkForUpdate, deferReload, setRegistration, takeImmediateApply } from './updates'

/** At most one update check per minute when the app keeps coming back into view. */
const CHECK_EVERY_MS = 60_000

type Deps = { reload?: () => void; now?: () => number }

/**
 * Registers the service worker. A new version takes over by itself (skipWaiting + clientsClaim),
 * then the page must reload to run it. Reloading while the owner is typing would lose their
 * input, so the reload waits until the app is hidden, unless the owner asked for the update in
 * Settings. iOS home-screen apps are often resumed rather than relaunched, so the app also checks
 * for a new version when it comes back into view. Returns a function that removes the listeners.
 */
export function startUpdates({ reload = () => window.location.reload(), now = () => Date.now() }: Deps = {}): () => void {
  let lastCheck = -Infinity
  let reloaded = false
  const cleanups: (() => void)[] = []

  const reloadOnce = () => {
    if (reloaded) return
    reloaded = true
    deferReload(undefined)
    reload()
  }

  const onNeedReload = () => {
    if (document.visibilityState === 'hidden' || takeImmediateApply(now())) return reloadOnce()
    const onHidden = () => {
      if (document.visibilityState !== 'hidden') return
      document.removeEventListener('visibilitychange', onHidden)
      reloadOnce()
    }
    document.addEventListener('visibilitychange', onHidden)
    cleanups.push(() => document.removeEventListener('visibilitychange', onHidden))
    deferReload(reloadOnce)
  }

  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    if (now() - lastCheck < CHECK_EVERY_MS) return
    lastCheck = now()
    void checkForUpdate()
  }

  registerSW({
    immediate: true,
    onNeedReload,
    onRegisteredSW(_url, reg) {
      setRegistration(reg)
      document.addEventListener('visibilitychange', onVisible)
      cleanups.push(() => document.removeEventListener('visibilitychange', onVisible))
    },
    onRegisterError(error) {
      console.error('Service worker registration failed', error)
    },
  })

  return () => {
    cleanups.forEach((c) => c())
    deferReload(undefined)
  }
}
