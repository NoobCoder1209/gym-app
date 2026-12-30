import { afterEach, describe, expect, it, vi } from 'vitest'
import { installStaleChunkReload, isChunkLoadError, reloadOnce } from './staleChunk'

afterEach(() => {
  sessionStorage.clear()
})

describe('stale chunk recovery', () => {
  it('recognises failed dynamic imports in each browser', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /gym-app/assets/x.js'))).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(isChunkLoadError(new Error('broken data'))).toBe(false)
    expect(isChunkLoadError('nope')).toBe(false)
  })

  it('reloads only once per session', () => {
    const reload = vi.fn()
    expect(reloadOnce(reload)).toBe(true)
    expect(reloadOnce(reload)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads again once the loop window has passed', () => {
    const reload = vi.fn()
    expect(reloadOnce(reload, 1_000)).toBe(true)
    expect(reloadOnce(reload, 20_000)).toBe(false)
    expect(reloadOnce(reload, 40_000)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('reloads on vite:preloadError, once', () => {
    const reload = vi.fn()
    const stop = installStaleChunkReload(reload)
    window.dispatchEvent(new Event('vite:preloadError'))
    window.dispatchEvent(new Event('vite:preloadError'))
    expect(reload).toHaveBeenCalledTimes(1)
    stop()
  })
})
