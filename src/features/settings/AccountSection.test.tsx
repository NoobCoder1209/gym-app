import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
import type { Session } from '../../sync/auth'
import { resetDb } from '../../test/db'
import { AccountSection } from './AccountSection'

let session: Session = { email: null, status: 'signed_out' }

const auth = vi.hoisted(() => ({
  signIn: vi.fn(),
  createAccount: vi.fn(),
  signOut: vi.fn(async () => {}),
}))
const engine = vi.hoisted(() => ({ syncNow: vi.fn() }))

vi.mock('../../sync/auth', () => ({ useSession: () => session, MIN_PASSWORD: 8, ...auth }))
vi.mock('../../sync/engine', () => engine)

beforeEach(async () => {
  await resetDb()
  session = { email: null, status: 'signed_out' }
  vi.clearAllMocks()
})

type User = ReturnType<typeof userEvent.setup>

async function fill(user: User, email = 'a@b.co', password = 'correct horse') {
  await user.type(screen.getByLabelText('Email'), email)
  await user.type(screen.getByLabelText('Password'), password)
}

describe('AccountSection', () => {
  it('says sync is not set up when the build has no project', () => {
    session = { email: null, status: 'off' }
    render(<AccountSection />)
    expect(screen.getByText("Sync isn't set up in this build.")).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it('signs in with email and password', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    const email = screen.getByLabelText('Email')
    const password = screen.getByLabelText('Password')
    expect(email).toHaveAttribute('autocomplete', 'username')
    expect(email).toHaveAttribute('inputMode', 'email')
    expect(password).toHaveAttribute('autocomplete', 'current-password')
    expect(password).toHaveAttribute('type', 'password')
    expect(screen.getByText("Forgot it? It can be reset in the Supabase dashboard (see the app's README).")).toBeInTheDocument()
    expect(email).toHaveAttribute('autocorrect', 'off')
    expect(email).toHaveAttribute('spellcheck', 'false')

    auth.signIn.mockResolvedValueOnce({ ok: true })
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.signIn).toHaveBeenCalledWith('a@b.co', 'correct horse')
  })

  it('shows and hides the password', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
  })

  it.each([
    ['invalid_credentials', 'Wrong email or password.'],
    ['email_not_confirmed', 'Confirm your email first: tap the link in the email from Supabase, then sign in here.'],
    ['too_many_tries', 'Too many tries. Wait a few minutes.'],
    ['rate_limited', 'Too many emails sent. Try again in an hour.'],
    ['offline', "No connection. Try again when you're online."],
    ['invalid_email', 'Enter a valid email address.'],
    ['weak_password', 'Use at least 8 characters.'],
    ['email_not_authorized', 'Use the email of your Supabase account.'],
    ['error', "Couldn't sign in. Try again in a moment."],
  ])('shows the %s error when signing in', async (reason, text) => {
    const user = userEvent.setup()
    render(<AccountSection />)
    auth.signIn.mockResolvedValueOnce({ ok: false, reason })
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('creates an account and asks to confirm the email', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'new-password')
    auth.createAccount.mockResolvedValueOnce({ ok: true, signedIn: false })
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(auth.createAccount).toHaveBeenCalledWith('a@b.co', 'correct horse')
    expect(
      await screen.findByText('Check your email and tap the confirmation link, then come back here and sign in.'),
    ).toBeInTheDocument()
    // Back to signing in, with the email kept.
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('a@b.co')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('locks the mode switch while a request runs', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    let finish!: (v: unknown) => void
    auth.signIn.mockReturnValueOnce(new Promise((r) => (finish = r)))
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled()
    finish({ ok: true })
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled())
  })

  it.each([
    ['user_exists', 'That email already has an account. Sign in instead.'],
    ['signup_disabled', 'New accounts are turned off for this app.'],
    ['weak_password', 'Use at least 8 characters.'],
    ['rate_limited', 'Too many emails sent. Try again in an hour.'],
    ['email_not_authorized', 'Use the email of your Supabase account.'],
    ['error', "Couldn't create the account. Try again in a moment."],
  ])('shows the %s error when creating an account', async (reason, text) => {
    const user = userEvent.setup()
    render(<AccountSection />)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    auth.createAccount.mockResolvedValueOnce({ ok: false, reason })
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('switches back from creating an account to signing in', async () => {
    const user = userEvent.setup()
    render(<AccountSection />)
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await user.click(screen.getByRole('button', { name: 'I have an account' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password')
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
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})
