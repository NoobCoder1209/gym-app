import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type AuthCallback = (event: string, session: { user: { email: string } } | null) => void

const fake = {
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  getSession: vi.fn(async () => ({ data: { session: null as { user: { email: string } } | null }, error: null })),
  onAuthStateChange: vi.fn((cb: AuthCallback) => {
    authCallback = cb
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  }),
}
let authCallback: AuthCallback = () => {}
const createClient = vi.fn((..._args: unknown[]) => ({ auth: fake }))

vi.mock('@supabase/supabase-js', () => ({ createClient: (...args: unknown[]) => createClient(...args) }))

async function load(configured = true) {
  vi.resetModules()
  if (configured) {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_test')
  } else {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
  }
  const client = await import('./client')
  const auth = await import('./auth')
  return { ...client, ...auth }
}

const apiError = (status: number, code?: string, message = 'error') => Object.assign(new Error(message), { status, code, name: 'AuthApiError' })

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('sync client', () => {
  it('is off without the env vars', async () => {
    const m = await load(false)
    expect(m.supabase).toBeNull()
    expect(m.syncConfigured()).toBe(false)
    const { result } = renderHook(() => m.useSession())
    expect(result.current.status).toBe('off')
    expect(createClient).not.toHaveBeenCalled()
  })

  it('creates a client that keeps the session and ignores the URL', async () => {
    const m = await load()
    expect(m.syncConfigured()).toBe(true)
    const [url, key, options] = createClient.mock.calls[0] as [string, string, { auth: Record<string, boolean> }]
    expect([url, key]).toEqual(['https://example.supabase.co', 'sb_publishable_test'])
    expect(options.auth).toMatchObject({ persistSession: true, autoRefreshToken: true, detectSessionInUrl: false })
  })

  it('sends keepalive requests only inside withKeepalive, and only for small bodies', async () => {
    const m = await load()
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'))
    const options = createClient.mock.calls[0][2] as { global: { fetch: typeof fetch } }
    await options.global.fetch('https://example.supabase.co/x', { method: 'POST', body: '{}' })
    expect(spy.mock.calls[0][1]?.keepalive).toBeUndefined()
    await m.withKeepalive(() => options.global.fetch('https://example.supabase.co/x', { method: 'POST', body: '{}' }))
    expect(spy.mock.calls[1][1]?.keepalive).toBe(true)
    await m.withKeepalive(() =>
      options.global.fetch('https://example.supabase.co/x', { method: 'POST', body: 'x'.repeat(50_000) }),
    )
    expect(spy.mock.calls[2][1]?.keepalive).toBeUndefined()
    // Measured in bytes: 30,000 Cyrillic letters are 60,000 bytes.
    await m.withKeepalive(() =>
      options.global.fetch('https://example.supabase.co/x', { method: 'POST', body: 'я'.repeat(30_000) }),
    )
    expect(spy.mock.calls[3][1]?.keepalive).toBeUndefined()
    spy.mockRestore()
  })
})

describe('sendCode', () => {
  it('rejects a bad email without calling Supabase', async () => {
    const m = await load()
    expect(await m.sendCode('bad')).toEqual({ ok: false, reason: 'invalid_email' })
    expect(fake.signInWithOtp).not.toHaveBeenCalled()
  })

  it('trims the email and asks Supabase to create the user once', async () => {
    const m = await load()
    fake.signInWithOtp.mockResolvedValue({ data: {}, error: null })
    expect(await m.sendCode('  a@b.co ')).toEqual({ ok: true })
    expect(fake.signInWithOtp).toHaveBeenCalledWith({ email: 'a@b.co', options: { shouldCreateUser: true } })
    expect(m.pendingCode()).toMatchObject({ email: 'a@b.co' })
  })

  it('maps 429 to rate_limited and a network failure to offline', async () => {
    const m = await load()
    fake.signInWithOtp.mockResolvedValueOnce({ data: {}, error: apiError(429, 'over_email_send_rate_limit') })
    expect(await m.sendCode('a@b.co')).toEqual({ ok: false, reason: 'rate_limited' })
    fake.signInWithOtp.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await m.sendCode('c@d.co')).toEqual({ ok: false, reason: 'offline' })
    fake.signInWithOtp.mockResolvedValueOnce({
      data: {},
      error: Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError', status: 0 }),
    })
    expect(await m.sendCode('e@f.co')).toEqual({ ok: false, reason: 'offline' })
    fake.signInWithOtp.mockResolvedValueOnce({ data: {}, error: apiError(500, 'unexpected_failure') })
    expect(await m.sendCode('g@h.co')).toEqual({ ok: false, reason: 'error' })
    fake.signInWithOtp.mockResolvedValueOnce({ data: {}, error: apiError(429, 'over_request_rate_limit') })
    expect(await m.sendCode('i@j.co')).toEqual({ ok: false, reason: 'too_many_tries' })
    fake.signInWithOtp.mockResolvedValueOnce({
      data: {},
      error: Object.assign(new Error('Service unavailable'), { name: 'AuthRetryableFetchError', status: 503 }),
    })
    expect(await m.sendCode('k@l.co')).toEqual({ ok: false, reason: 'error' })
  })

  it('waits 60 s before sending another code to the same address', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    const m = await load()
    fake.signInWithOtp.mockResolvedValue({ data: {}, error: null })
    expect(await m.sendCode('a@b.co')).toEqual({ ok: true })
    vi.setSystemTime(1_030_000)
    expect(await m.sendCode('a@b.co')).toEqual({ ok: false, reason: 'too_soon', retryIn: 30 })
    vi.setSystemTime(1_061_000)
    expect(await m.sendCode('a@b.co')).toEqual({ ok: true })
    expect(fake.signInWithOtp).toHaveBeenCalledTimes(2)
  })

  it('keeps the code step for an hour, so an app restart returns to it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    let m = await load()
    fake.signInWithOtp.mockResolvedValue({ data: {}, error: null })
    await m.sendCode('a@b.co')
    m = await load()
    expect(m.pendingCode()).toEqual({ email: 'a@b.co', sentAt: 1_000_000 })
    vi.setSystemTime(1_000_000 + 60 * 60_000 + 1)
    expect(m.pendingCode()).toBeNull()
  })
})

describe('verifyCode', () => {
  it('rejects a code that is not 6 to 10 digits without calling Supabase', async () => {
    const m = await load()
    expect(await m.verifyCode('a@b.co', '12345')).toEqual({ ok: false, reason: 'bad_code' })
    expect(await m.verifyCode('a@b.co', '12345678901')).toEqual({ ok: false, reason: 'bad_code' })
    expect(fake.verifyOtp).not.toHaveBeenCalled()
  })

  it('verifies a code and forgets the pending step', async () => {
    const m = await load()
    fake.signInWithOtp.mockResolvedValue({ data: {}, error: null })
    await m.sendCode('a@b.co')
    fake.verifyOtp.mockResolvedValue({ data: { session: { user: { email: 'a@b.co' } } }, error: null })
    expect(await m.verifyCode(' a@b.co ', ' 12345678 ')).toEqual({ ok: true })
    expect(fake.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '12345678', type: 'email' })
    expect(m.pendingCode()).toBeNull()
  })

  it('maps a wrong or expired code (403 otp_expired) to bad_code', async () => {
    const m = await load()
    fake.verifyOtp.mockResolvedValueOnce({ data: {}, error: apiError(403, 'otp_expired', 'Token has expired or is invalid') })
    expect(await m.verifyCode('a@b.co', '123456')).toEqual({ ok: false, reason: 'bad_code' })
    fake.verifyOtp.mockResolvedValueOnce({ data: {}, error: apiError(429, 'over_request_rate_limit') })
    expect(await m.verifyCode('a@b.co', '123456')).toEqual({ ok: false, reason: 'too_many_tries' })
    fake.verifyOtp.mockResolvedValueOnce({ data: {}, error: apiError(429, 'over_email_send_rate_limit') })
    expect(await m.verifyCode('a@b.co', '123456')).toEqual({ ok: false, reason: 'rate_limited' })
    fake.verifyOtp.mockResolvedValueOnce({
      data: {},
      error: Object.assign(new Error('Bad gateway'), { name: 'AuthRetryableFetchError', status: 502 }),
    })
    expect(await m.verifyCode('a@b.co', '123456')).toEqual({ ok: false, reason: 'error' })
    fake.verifyOtp.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await m.verifyCode('a@b.co', '123456')).toEqual({ ok: false, reason: 'offline' })
    fake.verifyOtp.mockResolvedValueOnce({ data: {}, error: apiError(500) })
    expect(await m.verifyCode('a@b.co', '123456')).toEqual({ ok: false, reason: 'error' })
  })
})

describe('useSession', () => {
  it('follows sign-in, and a sign-out the owner did not ask for becomes expired', async () => {
    const m = await load()
    const { result } = renderHook(() => m.useSession())
    await act(async () => {})
    expect(result.current).toEqual({ email: null, status: 'signed_out' })

    act(() => authCallback('SIGNED_IN', { user: { email: 'a@b.co' } }))
    expect(result.current).toEqual({ email: 'a@b.co', status: 'signed_in' })

    // A failed token refresh signs the client out by itself.
    act(() => authCallback('SIGNED_OUT', null))
    expect(result.current).toEqual({ email: 'a@b.co', status: 'expired' })
  })

  it('treats an explicit sign-out as signed out', async () => {
    const m = await load()
    const { result } = renderHook(() => m.useSession())
    act(() => authCallback('SIGNED_IN', { user: { email: 'a@b.co' } }))
    fake.signOut.mockImplementationOnce(async () => {
      authCallback('SIGNED_OUT', null)
      return { error: null }
    })
    await act(() => m.signOut())
    expect(result.current).toEqual({ email: null, status: 'signed_out' })
    expect(fake.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('runs the sign-out hooks (the engine forgets its sync state)', async () => {
    const m = await load()
    const hook = vi.fn()
    m.onSignOut(hook)
    await m.signOut()
    expect(hook).toHaveBeenCalledTimes(1)
  })

  it('opens as expired when the stored session is gone but the app was signed in', async () => {
    let m = await load()
    act(() => authCallback('SIGNED_IN', { user: { email: 'a@b.co' } }))
    m = await load()
    const { result } = renderHook(() => m.useSession())
    await act(async () => {})
    expect(result.current).toEqual({ email: 'a@b.co', status: 'expired' })
  })

  it('opens as signed in when the stored session is still there', async () => {
    fake.getSession.mockResolvedValueOnce({ data: { session: { user: { email: 'a@b.co' } } }, error: null })
    const m = await load()
    const { result } = renderHook(() => m.useSession())
    await act(async () => {})
    expect(result.current).toEqual({ email: 'a@b.co', status: 'signed_in' })
  })
})
