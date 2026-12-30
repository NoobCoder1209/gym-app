import { useSyncExternalStore } from 'react'
import { supabase } from './client'

export type SessionStatus = 'off' | 'signed_out' | 'signed_in' | 'expired'
export type Session = { email: string | null; status: SessionStatus }

export type SendResult =
  | { ok: true }
  | { ok: false; reason: 'invalid_email' | 'rate_limited' | 'too_many_tries' | 'offline' | 'error' }
  | { ok: false; reason: 'too_soon'; retryIn: number }
export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'bad_code' | 'rate_limited' | 'too_many_tries' | 'offline' | 'error' }

/** The email of the account this device was signed in to. Set on sign-in, cleared on sign-out. */
const ACCOUNT_KEY = 'gym:sync-account'
/** `{email, sentAt}` of the last code sent, so the code step survives iOS killing the app. */
const PENDING_KEY = 'gym:sync-pending-code'
const PENDING_FOR_MS = 60 * 60_000
const RESEND_AFTER_MS = 60_000

const EMAIL = /.+@.+\..+/
const CODE = /^\d{6,10}$/

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode or storage full: the code step just won't survive a restart.
  }
}

type ErrorLike = { status?: number; code?: string; name?: string }

/** No network. A retryable error with a 5xx status is the server failing, not the network. */
function isOffline(e: unknown): boolean {
  const err = (e ?? {}) as ErrorLike
  if (e instanceof TypeError) return true
  if (err.name === 'AuthRetryableFetchError') return !(typeof err.status === 'number' && err.status >= 500)
  return err.status === 0
}

/** Too many emails (the hourly sender limit) vs too many requests (tries) in a short time. */
function rateLimit(e: ErrorLike): 'rate_limited' | 'too_many_tries' | null {
  if (e.code === 'over_request_rate_limit') return 'too_many_tries'
  if (e.code === 'over_email_send_rate_limit' || e.status === 429) return 'rate_limited'
  return null
}

// Session store ----------------------------------------------------------------------------

let session: Session = initialSession()
const listeners = new Set<() => void>()
/** True while the owner signs out on purpose, so the SIGNED_OUT event isn't read as an expiry. */
let signingOut = false

function initialSession(): Session {
  if (!supabase) return { email: null, status: 'off' }
  const account = read<string>(ACCOUNT_KEY)
  // Optimistic until the stored session is checked, so a signed-in app doesn't flash the form.
  return account ? { email: account, status: 'signed_in' } : { email: null, status: 'signed_out' }
}

function set(next: Session): void {
  if (next.email === session.email && next.status === session.status) return
  session = next
  listeners.forEach((l) => l())
}

function signedIn(email: string | undefined | null): void {
  const e = email ?? read<string>(ACCOUNT_KEY) ?? null
  if (e) write(ACCOUNT_KEY, e)
  set({ email: e, status: 'signed_in' })
}

function signedOutBySystem(): void {
  const account = read<string>(ACCOUNT_KEY)
  // A device that was signed in and lost its session (refresh failed, token revoked) must ask
  // the owner to sign in again; a device that never signed in is simply signed out.
  set(account && !signingOut ? { email: account, status: 'expired' } : { email: null, status: 'signed_out' })
}

if (supabase) {
  supabase.auth.onAuthStateChange((event, s) => {
    if (s?.user) signedIn(s.user.email)
    else if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') signedOutBySystem()
  })
  void supabase.auth
    .getSession()
    .then(({ data }) => (data.session?.user ? signedIn(data.session.user.email) : signedOutBySystem()))
    .catch(() => {
      // Can't read the stored session: keep the optimistic state; the next sync finds out.
    })
}

export function getSession(): Session {
  return session
}

/** Called by the sync engine when the server rejects the session (401). */
export function markExpired(): void {
  if (session.status === 'signed_in') set({ email: session.email, status: 'expired' })
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSession(): Session {
  return useSyncExternalStore(subscribeSession, getSession, getSession)
}

// Sign-in ------------------------------------------------------------------------------------

/** The code step in progress, if a code was sent to this device in the last hour. */
export function pendingCode(now: number = Date.now()): { email: string; sentAt: number } | null {
  const p = read<{ email: string; sentAt: number }>(PENDING_KEY)
  if (!p || now - p.sentAt > PENDING_FOR_MS) return null
  return p
}

export function clearPendingCode(): void {
  write(PENDING_KEY, null)
}

/** Emails a sign-in code. Never re-sends by itself; the same address must wait 60 s. */
export async function sendCode(rawEmail: string): Promise<SendResult> {
  const email = rawEmail.trim()
  if (!EMAIL.test(email)) return { ok: false, reason: 'invalid_email' }
  if (!supabase) return { ok: false, reason: 'error' }
  const now = Date.now()
  const pending = pendingCode(now)
  if (pending && pending.email === email && now - pending.sentAt < RESEND_AFTER_MS) {
    return { ok: false, reason: 'too_soon', retryIn: Math.ceil((RESEND_AFTER_MS - (now - pending.sentAt)) / 1000) }
  }
  try {
    // shouldCreateUser is needed for the very first sign-in; lock sign-ups in the dashboard after.
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
    if (error) {
      if (isOffline(error)) return { ok: false, reason: 'offline' }
      return { ok: false, reason: rateLimit(error) ?? 'error' }
    }
  } catch (e) {
    return { ok: false, reason: isOffline(e) ? 'offline' : 'error' }
  }
  write(PENDING_KEY, { email, sentAt: now })
  return { ok: true }
}

/** Signs in with the emailed code (6 to 10 digits). */
export async function verifyCode(rawEmail: string, rawCode: string): Promise<VerifyResult> {
  const email = rawEmail.trim()
  const code = rawCode.replace(/\s/g, '')
  if (!CODE.test(code)) return { ok: false, reason: 'bad_code' }
  if (!supabase) return { ok: false, reason: 'error' }
  try {
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
    if (error) {
      if (isOffline(error)) return { ok: false, reason: 'offline' }
      const limited = rateLimit(error)
      if (limited) return { ok: false, reason: limited }
      // Supabase answers 403 otp_expired for both a wrong and an expired code.
      if (error.status === 403 || error.code === 'otp_expired') return { ok: false, reason: 'bad_code' }
      return { ok: false, reason: 'error' }
    }
    clearPendingCode()
    signedIn(data.session?.user?.email ?? email)
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: isOffline(e) ? 'offline' : 'error' }
  }
}

const signOutHooks = new Set<() => Promise<void> | void>()

/** Lets the sync engine forget its state (what was synced, the pull cursor) on sign-out. */
export function onSignOut(hook: () => Promise<void> | void): () => void {
  signOutHooks.add(hook)
  return () => signOutHooks.delete(hook)
}

/** Signs this device out. The local data stays. */
export async function signOut(): Promise<void> {
  write(ACCOUNT_KEY, null)
  clearPendingCode()
  signingOut = true
  try {
    if (supabase) await supabase.auth.signOut({ scope: 'local' })
  } catch {
    // Offline: the local session is gone anyway.
  } finally {
    signingOut = false
  }
  for (const hook of signOutHooks) await hook()
  set(supabase ? { email: null, status: 'signed_out' } : { email: null, status: 'off' })
}
