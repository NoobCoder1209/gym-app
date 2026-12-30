import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Options = {
  onNeedReload?: () => void
  onRegisteredSW?: (url: string, reg: ServiceWorkerRegistration | undefined) => void
  onRegisterError?: (e: unknown) => void
}
let options: Options = {}

vi.mock('virtual:pwa-register', () => ({
  registerSW: (o: Options) => {
    options = o
    return async () => {}
  },
}))

import { startUpdates } from './pwa'
import { requestImmediateApply, setRegistration } from './updates'

let visibility: DocumentVisibilityState = 'visible'
let stop: () => void = () => {}

function setVisibility(v: DocumentVisibilityState) {
  visibility = v
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})

afterEach(() => {
  stop()
  setRegistration(undefined)
  vi.restoreAllMocks()
})

function start(now = () => 0) {
  const reload = vi.fn()
  stop = startUpdates({ reload, now })
  return reload
}

describe('startUpdates', () => {
  it('waits for the app to be hidden before reloading into a new version', () => {
    const reload = start()
    options.onNeedReload!()
    expect(reload).not.toHaveBeenCalled()
    setVisibility('hidden')
    expect(reload).toHaveBeenCalledTimes(1)
    setVisibility('visible')
    setVisibility('hidden')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads at once when the app is already hidden', () => {
    const reload = start()
    visibility = 'hidden'
    options.onNeedReload!()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads at once when the owner asked for the update', () => {
    const reload = start()
    requestImmediateApply()
    options.onNeedReload!()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('applies a deferred update at once when the owner asks', () => {
    const reload = start()
    options.onNeedReload!()
    expect(reload).not.toHaveBeenCalled()
    requestImmediateApply()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('checks for a new version on resume at most once a minute', () => {
    let t = 0
    start(() => t)
    const reg = { update: vi.fn(async () => {}), installing: null, waiting: null } as unknown as ServiceWorkerRegistration
    options.onRegisteredSW!('sw.js', reg)

    setVisibility('visible')
    t = 30_000
    setVisibility('visible')
    expect(reg.update).toHaveBeenCalledTimes(1)
    t = 61_000
    setVisibility('visible')
    expect(reg.update).toHaveBeenCalledTimes(2)
  })

  it('logs a failed registration', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    start()
    options.onRegisterError!(new Error('blocked'))
    expect(log).toHaveBeenCalledWith('Service worker registration failed', expect.any(Error))
  })
})
