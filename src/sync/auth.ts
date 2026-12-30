import { useSyncExternalStore } from 'react'
import { supabase } from './client'

export type SessionStatus = 'off' | 'signed_out' | 'signed_in' | 'expired'
export type Session = { email: string | null; status: SessionStatus }

export type AuthFailure =
  | 'invalid_email'
  | 'weak_password'
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'user_exists'
  | 'signup_disabled'
  | 'email_not_authorized'
  | 'too_many_tries'
  | 'rate_limited'
  | 'offline'
  | 'error'
export type SignInResult = { ok: true } | { ok: false; reason: AuthFailure }
/** `signedIn: false` means the account waits for its email confirmation. */
export type CreateAccountResult = { ok: true; signedIn: boolean } | { ok: false; reason: AuthFailure }

/** The email of the account this device was signed in to. Set on sign-in, cleared on sign-out. */
const ACCOUNT_KEY = 'gym:sync-account'
/** Where the confirmation link in the sign-up email lands. It only confirms; the app signs in. */
const SITE_URL = 'https://noobcoder1209.github.io/gym-app/'
export const MIN_PASSWORD = 8

const EMAIL = /.+@.+\..+/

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
    // Private mode or storage full: the device just won't remember it was signed in.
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

/** Maps a Supabase Auth error on its `code` and `status`, never on the English message. */
function failure(e: unknown): AuthFailure {
  if (isOffline(e)) return 'offline'
  const { code, status } = (e ?? {}) as ErrorLike
  switch (code) {
    case 'invalid_credentials':
      return 'invalid_credentials'
    case 'email_not_confirmed':
      return 'email_not_confirmed'
    case 'weak_password':
      return 'weak_password'
    case 'user_already_exists':
    case 'email_exists':
      return 'user_exists'
    case 'signup_disabled':
      return 'signup_disabled'
    case 'email_address_not_authorized':
      // The built-in sender only mails members of the Supabase organisation.
      return 'email_not_authorized'
    case 'email_address_invalid':
      return 'invalid_email'
    case 'over_request_rate_limit':
      return 'too_many_tries'
    case 'over_email_send_rate_limit':
      return 'rate_limited'
  }
  if (status === 429) return 'too_many_tries'
  return 'error'
}

/** Client-side checks before any request. Only a new password must meet the length rule. */
function checkInput(email: string, password: string, newPassword: boolean): AuthFailure | null {
  if (!EMAIL.test(email)) return 'invalid_email'
  if (newPassword && password.length < MIN_PASSWORD) return 'weak_password'
  if (!password) return 'invalid_credentials'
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

// The code-based sign-in of an earlier build kept its step here; it is gone now.
try {
  localStorage.removeItem('gym:sync-pending-code')
} catch {
  // ignore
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

/** Signs in with email and password (once per device; the session then refreshes by itself). */
export async function signIn(rawEmail: string, password: string): Promise<SignInResult> {
  const email = rawEmail.trim()
  const bad = checkInput(email, password, false)
  if (bad) return { ok: false, reason: bad }
  if (!supabase) return { ok: false, reason: 'error' }
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return { ok: false, reason: failure(error) }
    signedIn(data.session?.user?.email ?? email)
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: failure(e) }
  }
}

/**
 * Creates the owner's account. With "Confirm email" on, Supabase emails a link and returns no
 * session: the link (it may open in Safari) only confirms the account, then the owner signs in
 * here. With confirmations off, the owner is signed in at once.
 */
export async function createAccount(rawEmail: string, password: string): Promise<CreateAccountResult> {
  const email = rawEmail.trim()
  const bad = checkInput(email, password, true)
  if (bad) return { ok: false, reason: bad }
  if (!supabase) return { ok: false, reason: 'error' }
  try {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: SITE_URL } })
    if (error) return { ok: false, reason: failure(error) }
    // For an email that already has a confirmed account, Supabase answers "success" with a user
    // that has no identities (so the API doesn't reveal which emails exist).
    if (data.user && data.user.identities?.length === 0) return { ok: false, reason: 'user_exists' }
    if (data.session) {
      signedIn(data.session.user?.email ?? email)
      return { ok: true, signedIn: true }
    }
    return { ok: true, signedIn: false }
  } catch (e) {
    return { ok: false, reason: failure(e) }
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
