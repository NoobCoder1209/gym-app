import { registerSW } from 'virtual:pwa-register'
import { checkForUpdate, setRegistration } from './updates'

/**
 * Registers the service worker. With `registerType: 'autoUpdate'` a new version takes over
 * and the page reloads by itself. iOS home-screen apps are often resumed rather than relaunched,
 * so also look for a new version every time the app comes back into view.
 */
export function startUpdates(): void {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      setRegistration(reg)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void checkForUpdate()
      })
    },
  })
}
