import { useEffect, useState } from 'react'
import { db } from '../../db/db'
import { clearPendingCode, pendingCode, sendCode, signOut, useSession, verifyCode, type SendResult, type VerifyResult } from '../../sync/auth'
import { syncNow, type SyncResult } from '../../sync/engine'
import { Button, ConfirmSheet, Group, TextField } from '../shared/ui'
import { syncedAgo } from './syncedAgo'

const SEND_ERRORS: Record<Exclude<SendResult, { ok: true }>['reason'], string> = {
  invalid_email: 'Enter a valid email address.',
  rate_limited: 'Too many emails sent. Try again in an hour.',
  too_many_tries: 'Too many tries. Wait a few minutes.',
  offline: "No connection. Try again when you're online.",
  error: "Couldn't send the code. Try again in a moment.",
  too_soon: 'A code was just sent. Wait a minute before asking for another.',
}

const VERIFY_ERRORS: Record<Exclude<VerifyResult, { ok: true }>['reason'], string> = {
  // Supabase can't tell a wrong code from an expired one, so one message covers both.
  bad_code: "That code didn't work or has expired. Check the latest email or send a new one.",
  rate_limited: 'Too many emails sent. Try again in an hour.',
  too_many_tries: 'Too many tries. Wait a few minutes.',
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
  const [email, setEmail] = useState(() => pendingCode()?.email ?? prefill)
  const [step, setStep] = useState<'email' | 'code'>(() => (pendingCode() ? 'code' : 'email'))
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function send() {
    setBusy(true)
    setError(null)
    const r = await sendCode(email)
    setBusy(false)
    if (r.ok) {
      setStep('code')
      setCode('')
    } else if (r.reason === 'too_soon') {
      setStep('code')
      setError(`A code was just sent. You can ask for another in ${r.retryIn} s.`)
    } else {
      setError(SEND_ERRORS[r.reason])
    }
  }

  async function verify() {
    setBusy(true)
    setError(null)
    const r = await verifyCode(email, code)
    setBusy(false)
    if (!r.ok) setError(VERIFY_ERRORS[r.reason])
  }

  return (
    <div className="py-3">
      {expired && <p className="mb-3 text-[14px] font-semibold text-warn">Sign in again to keep syncing</p>}
      {step === 'email' ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <p className="text-[13px] text-muted">
            Sign in to keep your data on every device. We email you a code; there's no password.
          </p>
          <TextField
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" disabled={busy || !email.trim()}>
            Send code
          </Button>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void verify()
          }}
        >
          <p className="text-[13px] text-muted">
            Check your email: we sent a code to <b className="text-text">{email}</b>. It can take a minute to arrive.
          </p>
          <TextField
            label="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <Button type="submit" disabled={busy || code.length < 6}>
            Sign in
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => void send()}>
              Send a new code
            </Button>
            <Button
              variant="ghost"
              className="flex-1"
              onClick={() => {
                clearPendingCode()
                setStep('email')
                setError(null)
              }}
            >
              Use another email
            </Button>
          </div>
        </form>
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

/** Settings › Account: sign in with an emailed code, sync status, sign out. */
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
