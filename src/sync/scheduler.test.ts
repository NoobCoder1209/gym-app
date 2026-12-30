import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodsRepo } from '../db/foods'
import { resetDb } from '../test/db'
import type { SessionStatus } from './auth'
import { applyRemote } from './records'
import { onLocalChange } from './signal'
import { appSyncDeps, requestSync, startSync } from './scheduler'

let visibility: DocumentVisibilityState = 'visible'
let status: SessionStatus = 'signed_in'
let statusListeners: (() => void)[] = []
let stop: () => void = () => {}

function deps() {
  const sync = vi.fn(async () => ({ status: 'ok' as const, pushed: 0, pulled: 0 }))
  const pushNow = vi.fn(async () => {})
  stop = startSync({
    sync,
    pushNow,
    status: () => status,
    subscribeStatus: (l) => {
      statusListeners.push(l)
      return () => (statusListeners = statusListeners.filter((x) => x !== l))
    },
  })
  return { sync, pushNow }
}

function setVisibility(v: DocumentVisibilityState) {
  visibility = v
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  status = 'signed_in'
  statusListeners = []
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})

afterEach(() => {
  stop()
  vi.useRealTimers()
})

describe('startSync', () => {
  it('syncs on start', () => {
    const { sync } = deps()
    expect(sync).toHaveBeenCalledTimes(1)
  })

  it('syncs when the app comes back into view, at most once every 30 s', () => {
    const { sync } = deps()
    vi.advanceTimersByTime(31_000)
    setVisibility('hidden')
    setVisibility('visible')
    expect(sync).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(10_000)
    setVisibility('hidden')
    setVisibility('visible')
    expect(sync).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(25_000)
    setVisibility('hidden')
    setVisibility('visible')
    expect(sync).toHaveBeenCalledTimes(3)
  })

  it('syncs when the network comes back', () => {
    const { sync } = deps()
    window.dispatchEvent(new Event('online'))
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it('syncs 2 s after the last local write', () => {
    const { sync } = deps()
    requestSync()
    vi.advanceTimersByTime(1500)
    requestSync()
    vi.advanceTimersByTime(1500)
    expect(sync).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(600)
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it('pushes at once when the app is hidden or the page goes away', () => {
    const { pushNow } = deps()
    setVisibility('hidden')
    expect(pushNow).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('pagehide'))
    expect(pushNow).toHaveBeenCalledTimes(2)
  })

  it('does nothing while sync is off, signed out or expired', () => {
    for (const s of ['off', 'signed_out', 'expired'] as const) {
      status = s
      const { sync, pushNow } = deps()
      window.dispatchEvent(new Event('online'))
      requestSync()
      vi.advanceTimersByTime(3000)
      setVisibility('hidden')
      expect(sync).not.toHaveBeenCalled()
      expect(pushNow).not.toHaveBeenCalled()
      stop()
    }
  })

  it('syncs right after signing in', () => {
    status = 'signed_out'
    const { sync } = deps()
    expect(sync).not.toHaveBeenCalled()
    status = 'signed_in'
    statusListeners.forEach((l) => l())
    expect(sync).toHaveBeenCalledTimes(1)
  })

  it('stops listening when stopped', () => {
    const { sync } = deps()
    stop()
    window.dispatchEvent(new Event('online'))
    requestSync()
    vi.advanceTimersByTime(3000)
    expect(sync).toHaveBeenCalledTimes(1)
  })
})

describe('local change detection', () => {
  beforeEach(async () => {
    vi.useRealTimers()
    await resetDb()
  })

  it('a write through a repo signals a change, a sync write does not', async () => {
    const seen = vi.fn()
    const off = onLocalChange(seen)
    await foodsRepo.put({ name: 'Rice', per100: { kcal: 130, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'manual' })
    expect(seen).toHaveBeenCalled()
    seen.mockClear()
    await applyRemote([
      {
        kind: 'food',
        id: 'f2',
        data: { id: 'f2', name: 'Oats', per100: { kcal: 389, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'manual', updatedAt: 5 },
        updatedAt: 5,
      },
    ])
    expect(seen).not.toHaveBeenCalled()
    off()
  })
})

describe('app wiring', () => {
  beforeEach(async () => {
    vi.useRealTimers()
    await resetDb()
  })

  it('pushes only, with keepalive, when the app hides; a full sync otherwise', async () => {
    const { FakeServer } = await import('../test/fakeServer')
    const { createSyncEngine } = await import('./engine')
    const { db } = await import('../db/db')
    const server = new FakeServer()
    server.seed({ kind: 'food', id: 'remote', data: { id: 'remote', name: 'Oats', per100: { kcal: 389, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'manual', updatedAt: 3 }, updatedAt: 3 })
    const engine = createSyncEngine({ db, remote: () => server.remote(), status: () => 'signed_in' })
    const calls = vi.fn()
    const keepalive = <T,>(fn: () => Promise<T>): Promise<T> => {
      calls()
      return fn()
    }
    const wiring = appSyncDeps(engine, keepalive)
    await foodsRepo.put({ name: 'Rice', per100: { kcal: 130, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'manual' })

    await wiring.pushNow()
    expect(calls).toHaveBeenCalledTimes(1)
    expect(server.pushes).toHaveLength(1)
    expect(server.pulls).toBe(0)

    await wiring.sync()
    expect(server.pulls).toBe(1)
    expect(await db.foods.get('remote')).toBeDefined()
  })
})
