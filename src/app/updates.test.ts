import { afterEach, describe, expect, it, vi } from 'vitest'
import { cancelImmediateApply, checkForUpdate, requestImmediateApply, setRegistration, takeImmediateApply } from './updates'

afterEach(() => setRegistration(undefined))

describe('checkForUpdate', () => {
  it('reports unsupported when no service worker is registered', async () => {
    expect(await checkForUpdate()).toBe('unsupported')
  })

  it('reports up to date when the check finds nothing new', async () => {
    const reg = { update: vi.fn(async () => {}), installing: null, waiting: null } as unknown as ServiceWorkerRegistration
    setRegistration(reg)
    expect(await checkForUpdate()).toBe('current')
    expect(reg.update).toHaveBeenCalled()
  })

  it('reports updating when a new version is installing', async () => {
    const reg = { update: vi.fn(async () => {}), installing: {}, waiting: null } as unknown as ServiceWorkerRegistration
    setRegistration(reg)
    expect(await checkForUpdate()).toBe('updating')
  })

  it('reports offline when the check fails', async () => {
    const reg = { update: vi.fn(async () => { throw new TypeError('offline') }), installing: null, waiting: null } as unknown as ServiceWorkerRegistration
    setRegistration(reg)
    expect(await checkForUpdate()).toBe('offline')
  })
})

describe('checkForUpdate with a waiting worker', () => {
  it('reports updating when a new version is waiting and nothing is installing', async () => {
    const reg = { update: vi.fn(async () => {}), installing: null, waiting: {} } as unknown as ServiceWorkerRegistration
    setRegistration(reg)
    expect(await checkForUpdate()).toBe('updating')
  })
})

describe('immediate apply window', () => {
  it('can be cancelled when the check found nothing', () => {
    requestImmediateApply(1_000)
    cancelImmediateApply()
    expect(takeImmediateApply(2_000)).toBe(false)
  })
})
