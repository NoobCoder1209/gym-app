/**
 * Holds the service worker registration so Settings can check for a new version without
 * importing the PWA runtime. `pwa.ts` sets it at startup.
 */
let registration: ServiceWorkerRegistration | undefined

export function setRegistration(reg: ServiceWorkerRegistration | undefined): void {
  registration = reg
}

export type UpdateCheck = 'current' | 'updating' | 'offline' | 'unsupported'

/** Asks the server for a newer version. When one is found, the app reloads itself once it's ready. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!registration) return 'unsupported'
  try {
    await registration.update()
  } catch {
    return 'offline'
  }
  return registration.installing || registration.waiting ? 'updating' : 'current'
}
