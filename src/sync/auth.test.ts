import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type AuthCallback = (event: string, session: { user: { email: string } } | null) => void

const fake = {
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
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

const PASSWORD = 'correct horse'
const retryable = (status: number) =>
  Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError', status })

describe('signIn', () => {
  it('checks the email before calling Supabase, but not the password length', async () => {
    const m = await load()
    expect(await m.signIn('bad', PASSWORD)).toEqual({ ok: false, reason: 'invalid_email' })
    expect(await m.signIn('a@b.co', '')).toEqual({ ok: false, reason: 'invalid_credentials' })
    expect(fake.signInWithPassword).not.toHaveBeenCalled()
    // An older, shorter password still works.
    fake.signInWithPassword.mockResolvedValueOnce({ data: { session: { user: { email: 'a@b.co' } } }, error: null })
    expect(await m.signIn('a@b.co', 'short')).toEqual({ ok: true })
  })

  it('signs in with a trimmed email', async () => {
    const m = await load()
    fake.signInWithPassword.mockResolvedValueOnce({ data: { session: { user: { email: 'a@b.co' } } }, error: null })
    expect(await m.signIn('  a@b.co ', PASSWORD)).toEqual({ ok: true })
    expect(fake.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: PASSWORD })
    expect(m.getSession()).toEqual({ email: 'a@b.co', status: 'signed_in' })
  })

  it.each([
    [apiError(400, 'invalid_credentials'), 'invalid_credentials'],
    [apiError(400, 'email_not_confirmed'), 'email_not_confirmed'],
    [apiError(400, 'email_address_invalid'), 'invalid_email'],
    [apiError(429, 'over_request_rate_limit'), 'too_many_tries'],
    [apiError(429, 'over_email_send_rate_limit'), 'rate_limited'],
    [retryable(0), 'offline'],
    [retryable(503), 'error'],
    [apiError(500, 'unexpected_failure'), 'error'],
  ])('maps %o to %s', async (error, reason) => {
    const m = await load()
    fake.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error })
    expect(await m.signIn('a@b.co', PASSWORD)).toEqual({ ok: false, reason })
  })

  it('maps a thrown network error to offline', async () => {
    const m = await load()
    fake.signInWithPassword.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await m.signIn('a@b.co', PASSWORD)).toEqual({ ok: false, reason: 'offline' })
  })
})

describe('createAccount', () => {
  it('checks the email and password length before calling Supabase', async () => {
    const m = await load()
    expect(await m.createAccount('a@b', PASSWORD)).toEqual({ ok: false, reason: 'invalid_email' })
    expect(await m.createAccount('a@b.co', '1234567')).toEqual({ ok: false, reason: 'weak_password' })
    expect(fake.signUp).not.toHaveBeenCalled()
  })

  it('asks for the email confirmation when Supabase returns no session', async () => {
    const m = await load()
    fake.signUp.mockResolvedValueOnce({ data: { user: { email: 'a@b.co' }, session: null }, error: null })
    expect(await m.createAccount(' a@b.co ', PASSWORD)).toEqual({ ok: true, signedIn: false })
    expect(fake.signUp).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: PASSWORD,
      options: { emailRedirectTo: 'https://noobcoder1209.github.io/gym-app/' },
    })
    expect(m.getSession().status).toBe('signed_out')
  })

  it('reports an existing confirmed account (Supabase hides it behind a user with no identities)', async () => {
    const m = await load()
    fake.signUp.mockResolvedValueOnce({ data: { user: { email: 'a@b.co', identities: [] }, session: null }, error: null })
    expect(await m.createAccount('a@b.co', PASSWORD)).toEqual({ ok: false, reason: 'user_exists' })
  })

  it('forgets the old code-based sign-in step on start', async () => {
    localStorage.setItem('gym:sync-pending-code', '{"email":"a@b.co","sentAt":1}')
    await load()
    expect(localStorage.getItem('gym:sync-pending-code')).toBeNull()
  })

  it('is signed in at once when confirmations are off', async () => {
    const m = await load()
    fake.signUp.mockResolvedValueOnce({ data: { user: { email: 'a@b.co' }, session: { user: { email: 'a@b.co' } } }, error: null })
    expect(await m.createAccount('a@b.co', PASSWORD)).toEqual({ ok: true, signedIn: true })
    expect(m.getSession()).toEqual({ email: 'a@b.co', status: 'signed_in' })
  })

  it.each([
    [apiError(422, 'weak_password'), 'weak_password'],
    [apiError(422, 'user_already_exists'), 'user_exists'],
    [apiError(422, 'email_exists'), 'user_exists'],
    [apiError(403, 'signup_disabled'), 'signup_disabled'],
    [apiError(400, 'email_address_not_authorized'), 'email_not_authorized'],
    [apiError(400, 'email_address_invalid'), 'invalid_email'],
    [apiError(429, 'over_email_send_rate_limit'), 'rate_limited'],
    [apiError(429, 'over_request_rate_limit'), 'too_many_tries'],
    [retryable(0), 'offline'],
    [retryable(502), 'error'],
  ])('maps %o to %s', async (error, reason) => {
    const m = await load()
    fake.signUp.mockResolvedValueOnce({ data: { user: null, session: null }, error })
    expect(await m.createAccount('a@b.co', PASSWORD)).toEqual({ ok: false, reason })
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
