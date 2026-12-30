import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
import type { Session } from '../../sync/auth'
import { resetDb } from '../../test/db'
import { AccountSection } from './AccountSection'

let session: Session = { email: null, status: 'signed_out' }
let pending: { email: string; sentAt: number } | null = null

const auth = vi.hoisted(() => ({
  sendCode: vi.fn(),
  verifyCode: vi.fn(),
  signOut: vi.fn(async () => {}),
}))
const engine = vi.hoisted(() => ({ syncNow: vi.fn() }))

vi.mock('../../sync/auth', () => ({
  useSession: () => session,
  pendingCode: () => pending,
  clearPendingCode: () => {
    pending = null
  },
  ...auth,
}))
vi.mock('../../sync/engine', () => engine)

beforeEach(async () => {
  await resetDb()
  session = { email: null, status: 'signed_out' }
  pending = null
  vi.clearAllMocks()
})

async function sendCodeFor(user: ReturnType<typeof userEvent.setup>, email = 'a@b.co') {
  auth.sendCode.mockResolvedValueOnce({ ok: true })
  await user.type(screen.getByLabelText('Email'), email)
  await user.click(screen.getByRole('button', { name: 'Send code' }))
  return screen.findByLabelText('Code')
}

describe('AccountSection', () => {
  it('says sync is not set up when the build has no project', () => {
    session = { email: null, status: 'off' }
    render(<AccountSection />)
    expect(screen.getByText("Sync isn't set up in this build.")).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it('signs in with an emailed code', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    const code = await sendCodeFor(user)
    expect(auth.sendCode).toHaveBeenCalledWith('a@b.co')
    expect(screen.getByText(/Check your email/)).toBeInTheDocument()
    expect(code).toHaveAttribute('inputMode', 'numeric')
    expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    auth.verifyCode.mockResolvedValueOnce({ ok: true })
    await user.type(code, '12345678')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.verifyCode).toHaveBeenCalledWith('a@b.co', '12345678')
  })

  it.each([
    ['bad_code', "That code didn't work or has expired. Check the latest email or send a new one."],
    ['rate_limited', 'Too many emails sent. Try again in an hour.'],
    ['offline', "No connection. Try again when you're online."],
    ['too_many_tries', 'Too many tries. Wait a few minutes.'],
  ])('shows the %s error for a code', async (reason, text) => {
    const user = userEvent.setup()
    render(<AccountSection />)
    const code = await sendCodeFor(user)
    auth.verifyCode.mockResolvedValueOnce({ ok: false, reason })
    await user.type(code, '123456')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('shows send errors', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    auth.sendCode.mockResolvedValueOnce({ ok: false, reason: 'rate_limited' })
    await user.type(screen.getByLabelText('Email'), 'a@b.co')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(await screen.findByText('Too many emails sent. Try again in an hour.')).toBeInTheDocument()
    auth.sendCode.mockResolvedValueOnce({ ok: false, reason: 'invalid_email' })
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
  })

  it('returns to the code step after the app was closed', () => {
    pending = { email: 'a@b.co', sentAt: Date.now() - 5 * 60_000 }
    render(<AccountSection />)
    expect(screen.getByLabelText('Code')).toBeInTheDocument()
    expect(screen.getByText(/a@b\.co/)).toBeInTheDocument()
  })

  it('shows the account, the last sync and syncs on request', async () => {
    const user = userEvent.setup()
    session = { email: 'a@b.c', status: 'signed_in' }
    await db.syncState.put({ name: 'lastSyncedAt', value: Date.now() - 2 * 60_000 })
    render(<AccountSection />)
    expect(screen.getByText('Signed in as a@b.c')).toBeInTheDocument()
    expect(await screen.findByText('Last synced 2 min ago')).toBeInTheDocument()

    engine.syncNow.mockImplementationOnce(async () => {
      await db.syncState.put({ name: 'lastSyncedAt', value: Date.now() })
      return { status: 'ok', pushed: 3, pulled: 1 }
    })
    await user.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText('Synced.')).toBeInTheDocument()
    expect(await screen.findByText('Last synced just now')).toBeInTheDocument()

    engine.syncNow.mockResolvedValueOnce({ status: 'offline' })
    await user.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText("No connection. Your changes sync when you're back online.")).toBeInTheDocument()
  })

  it('says when it has not synced yet', async () => {
    session = { email: 'a@b.c', status: 'signed_in' }
    render(<AccountSection />)
    expect(await screen.findByText('Not synced yet')).toBeInTheDocument()
  })

  it('asks before signing out, and keeps the data', async () => {
    const user = userEvent.setup()
    session = { email: 'a@b.c', status: 'signed_in' }
    render(<AccountSection />)
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    const sheet = screen.getByRole('dialog', { name: 'Sign out?' })
    expect(within(sheet).getByText('Your data stays on this phone.')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Sign out' }))
    expect(auth.signOut).toHaveBeenCalled()
  })

  it('asks to sign in again when the session expired, with the email filled in', () => {
    session = { email: 'a@b.c', status: 'expired' }
    render(<AccountSection />)
    expect(screen.getByText('Sign in again to keep syncing')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('a@b.c')
  })
})
