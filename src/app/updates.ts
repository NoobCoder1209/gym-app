/**
 * Holds the service worker registration so Settings can check for a new version without
 * importing the PWA runtime. `pwa.ts` sets it at startup.
 */
let registration: ServiceWorkerRegistration | undefined

export function setRegistration(reg: ServiceWorkerRegistration | undefined): void {
  registration = reg
  if (!reg) {
    deferredReload = undefined
    applyNowUntil = 0
  }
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

/** How long a tap on "Check for updates" counts as permission to restart straight away. */
const APPLY_NOW_MS = 2 * 60_000

let applyNowUntil = 0
let deferredReload: (() => void) | undefined

/**
 * The owner asked for the update (Settings, "Check for updates"): restart into it as soon as
 * it is ready instead of waiting for the app to be hidden. Applies a waiting reload at once.
 */
export function requestImmediateApply(now: number = Date.now()): void {
  if (deferredReload) {
    const reload = deferredReload
    deferredReload = undefined
    reload()
    return
  }
  applyNowUntil = now + APPLY_NOW_MS
}

/** The check found nothing to install: close the window so a later update waits for a safe moment. */
export function cancelImmediateApply(): void {
  applyNowUntil = 0
}

/** True once, if the owner asked for the update in the last two minutes. */
export function takeImmediateApply(now: number = Date.now()): boolean {
  const yes = applyNowUntil > 0 && now <= applyNowUntil
  applyNowUntil = 0
  return yes
}

/** Remembers a reload that waits for the app to be hidden, so the owner can trigger it early. */
export function deferReload(reload: (() => void) | undefined): void {
  deferredReload = reload
}
