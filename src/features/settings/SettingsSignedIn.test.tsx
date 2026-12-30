import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'

vi.mock('../../sync/auth', () => ({
  useSession: () => ({ email: 'a@b.c', status: 'signed_in' }),
  pendingCode: () => null,
  clearPendingCode: () => {},
  sendCode: vi.fn(),
  verifyCode: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('../../sync/engine', () => ({ syncNow: vi.fn() }))

describe('SettingsPage when signed in', () => {
  it('drops the "only on this phone" note', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    )
    expect(screen.getByText('Signed in as a@b.c')).toBeInTheDocument()
    expect(screen.queryByText(/Your data lives only on this phone for now/)).not.toBeInTheDocument()
  })
})
