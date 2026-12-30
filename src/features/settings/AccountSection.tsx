import { useEffect, useState } from 'react'
import { db } from '../../db/db'
import { createAccount, MIN_PASSWORD, signIn, signOut, useSession, type AuthFailure } from '../../sync/auth'
import { syncNow, type SyncResult } from '../../sync/engine'
import { Button, ConfirmSheet, Group, TextField } from '../shared/ui'
import { syncedAgo } from './syncedAgo'

const AUTH_ERRORS: Record<AuthFailure, string> = {
  invalid_email: 'Enter a valid email address.',
  weak_password: `Use at least ${MIN_PASSWORD} characters.`,
  invalid_credentials: 'Wrong email or password.',
  email_not_confirmed: 'Confirm your email first: tap the link in the email from Supabase, then sign in here.',
  user_exists: 'That email already has an account. Sign in instead.',
  signup_disabled: 'New accounts are turned off for this app.',
  email_not_authorized: 'Use the email of your Supabase account.',
  too_many_tries: 'Too many tries. Wait a few minutes.',
  rate_limited: 'Too many emails sent. Try again in an hour.',
  offline: "No connection. Try again when you're online.",
  error: "Couldn't sign in. Try again in a moment.",
}

const SYNC_TEXT: Record<SyncResult['status'], string> = {
  ok: 'Synced.',
  offline: "No connection. Your changes sync when you're back online.",
  expired: 'Sign in again to keep syncing',
  signed_out: 'Sign in to sync.',
  off: "Sync isn't set up in this build.",
  error: "Sync didn't finish. It tries again by itself.",
}

function useLastSynced(refresh: number): number | null | undefined {
  const [at, setAt] = useState<number | null>()
  const [, tick] = useState(0)
  useEffect(() => {
    let live = true
    void db.syncState.get('lastSyncedAt').then((row) => live && setAt(typeof row?.value === 'number' ? row.value : null))
    return () => {
      live = false
    }
  }, [refresh])
  // Keep "2 min ago" current, and pick up syncs made in the background.
  useEffect(() => {
    const t = setInterval(() => {
      tick((n) => n + 1)
      void db.syncState.get('lastSyncedAt').then((row) => setAt(typeof row?.value === 'number' ? row.value : null))
    }, 30_000)
    return () => clearInterval(t)
  }, [])
  return at
}

function SignIn({ prefill, expired }: { prefill: string; expired: boolean }) {
  const [mode, setMode] = useState<'sign_in' | 'create'>('sign_in')
  const [email, setEmail] = useState(prefill)
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const creating = mode === 'create'

  async function submit() {
    setBusy(true)
    setError(null)
    setNotice(null)
    if (creating) {
      const r = await createAccount(email, password)
      setBusy(false)
      if (!r.ok) {
        return setError(r.reason === 'error' ? "Couldn't create the account. Try again in a moment." : AUTH_ERRORS[r.reason])
      }
      if (!r.signedIn) {
        // The link in the email only confirms the account; signing in happens here.
        setMode('sign_in')
        setPassword('')
        setNotice('Check your email and tap the confirmation link, then come back here and sign in.')
      }
      return
    }
    const r = await signIn(email, password)
    setBusy(false)
    if (!r.ok) setError(AUTH_ERRORS[r.reason])
  }

  return (
    <div className="py-3">
      {expired && <p className="mb-3 text-[14px] font-semibold text-warn">Sign in again to keep syncing</p>}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <p className="text-[13px] text-muted">
          {creating
            ? 'Create the account once. Then sign in on each of your devices with the same email and password.'
            : 'Sign in to keep your data on every device. Once per device.'}
        </p>
        <TextField
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="flex items-end gap-2">
          <TextField
            label="Password"
            className="min-w-0 flex-1"
            type={show ? 'text' : 'password'}
            autoComplete={creating ? 'new-password' : 'current-password'}
            autoCapitalize="none"
            hint={creating ? `At least ${MIN_PASSWORD} characters.` : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            aria-label={show ? 'Hide password' : 'Show password'}
            onClick={() => setShow((v) => !v)}
            className={`min-h-11 shrink-0 rounded-xl px-3 text-[13px] font-semibold text-accent ${creating ? 'mb-6' : ''}`}
          >
            {show ? 'Hide' : 'Show'}
          </button>
        </div>
        <Button type="submit" disabled={busy || !email.trim() || !password}>
          {creating ? 'Create account' : 'Sign in'}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setMode(creating ? 'sign_in' : 'create')
            setError(null)
            setNotice(null)
          }}
        >
          {creating ? 'I have an account' : 'Create account'}
        </Button>
        {!creating && <p className="text-[12px] text-muted">Forgot it? It can be reset in the Supabase dashboard (see the app's README).</p>}
      </form>
      {notice && (
        <p role="status" className="mt-3 text-[13px] text-text">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-warn">
          {error}
        </p>
      )}
    </div>
  )
}

function SignedIn({ email }: { email: string | null }) {
  const [refresh, setRefresh] = useState(0)
  const last = useLastSynced(refresh)
  const [result, setResult] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function sync() {
    setBusy(true)
    setResult(null)
    const r = await syncNow()
    setBusy(false)
    setResult(SYNC_TEXT[r.status])
    setRefresh((n) => n + 1)
  }

  return (
    <div className="py-3">
      <div className="font-semibold">Signed in as {email}</div>
      <div className="text-[13px] text-muted">
        {last === undefined ? '' : last === null ? 'Not synced yet' : `Last synced ${syncedAgo(last)}`}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => void sync()}>
          Sync now
        </Button>
        <Button variant="ghost" className="flex-1" onClick={() => setConfirming(true)}>
          Sign out
        </Button>
      </div>
      {result && (
        <p role="status" className="mt-2 text-[13px] text-muted">
          {result}
        </p>
      )}
      {confirming && (
        <ConfirmSheet
          title="Sign out?"
          body="Your data stays on this phone."
          confirmLabel="Sign out"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            setConfirming(false)
            await signOut()
          }}
        />
      )}
    </div>
  )
}

/** Settings › Account: sign in or create the account (email and password), sync status, sign out. */
export function AccountSection() {
  const session = useSession()
  return (
    <Group title="Account">
      {session.status === 'off' ? (
        <p className="py-3 text-[14px] text-muted">Sync isn't set up in this build.</p>
      ) : session.status === 'signed_in' ? (
        <SignedIn email={session.email} />
      ) : (
        <SignIn key={session.status} prefill={session.email ?? ''} expired={session.status === 'expired'} />
      )}
    </Group>
  )
}
