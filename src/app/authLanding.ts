/**
 * The email-confirmation link from Supabase lands on the app URL with tokens in the hash
 * (`#access_token=…&type=signup`, or `#error=…&error_code=otp_expired`). The app never uses those
 * tokens (the owner signs in with the password, and the link may have opened in Safari anyway).
 * This takes them out of the URL bar and history, routes to Settings, and leaves a one-off notice.
 */
export type AuthLanding = 'confirmed' | 'link_error'

const KEY = 'gym:auth-landing'
const AUTH_HASH = /^#(access_token|refresh_token|error)=/

export function parseAuthHash(hash: string): AuthLanding | null {
  if (!AUTH_HASH.test(hash) && !/[#&]type=signup(&|$)/.test(hash)) return null
  const params = new URLSearchParams(hash.slice(1))
  return params.has('error') || params.has('error_code') ? 'link_error' : 'confirmed'
}

type Loc = { hash: string; pathname: string }
type Hist = { replaceState: (data: unknown, unused: string, url: string) => void }

/** Run before the router starts. Returns what it found, if anything. */
export function handleAuthLanding(loc: Loc = window.location, hist: Hist = window.history): AuthLanding | null {
  const landing = parseAuthHash(loc.hash)
  if (!landing) return null
  // replaceState: the tokens leave the address bar and the back history.
  hist.replaceState(null, '', `${loc.pathname}#/settings`)
  try {
    sessionStorage.setItem(KEY, landing)
  } catch {
    // No storage: the notice is skipped, the cleanup above still happened.
  }
  return landing
}

/** The notice waiting for Settings, without consuming it. */
export function peekAuthLanding(): AuthLanding | null {
  try {
    const v = sessionStorage.getItem(KEY)
    return v === 'confirmed' || v === 'link_error' ? v : null
  } catch {
    return null
  }
}

export function clearAuthLanding(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

/** Reads the notice once. */
export function takeAuthLanding(): AuthLanding | null {
  const v = peekAuthLanding()
  clearAuthLanding()
  return v
}
