import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportAll } from '../../db/backup'
import { foodsRepo } from '../../db/foods'
import { resetDb } from '../../test/db'
import { nutrients, seedFood } from '../../test/seed'
import { cancelImmediateApply, checkForUpdate, requestImmediateApply } from '../../app/updates'
import { SettingsPage } from './SettingsPage'

vi.mock('../../app/updates', () => ({
  checkForUpdate: vi.fn(async () => 'current'),
  requestImmediateApply: vi.fn(),
  cancelImmediateApply: vi.fn(),
}))

beforeEach(resetDb)
afterEach(() => {
  vi.restoreAllMocks()
})

function renderSettings() {
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  )
}

describe('SettingsPage', () => {
  it('shows the app version and a way to check for updates', () => {
    renderSettings()
    expect(screen.getByText(/^Version /)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Check for updates/ })).toBeInTheDocument()
  })

  it('exports a backup file', async () => {
    const user = userEvent.setup()
    const create = vi.fn(() => 'blob:backup')
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderSettings()
    await user.click(screen.getByRole('button', { name: /Export a backup/ }))
    expect(create).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(/Backup saved/)).toBeInTheDocument()
  })

  it('restores a backup after confirming', async () => {
    const user = userEvent.setup()
    await seedFood('Rice', nutrients(130))
    const file = new File([await exportAll()], 'gym-backup.json', { type: 'application/json' })
    await resetDb()
    await seedFood('Banana', nutrients(89))

    renderSettings()
    await user.upload(screen.getByLabelText(/Restore from a backup/), file)
    expect(await screen.findByRole('dialog', { name: 'Replace your data?' })).toBeInTheDocument()
    expect(screen.getByText(/1 food, 0 meals and 0 days/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Replace my data' }))

    expect(await screen.findByText(/Backup restored/)).toBeInTheDocument()
    expect((await foodsRepo.all()).map((f) => f.name)).toEqual(['Rice'])
  })

  it('reports a bad file and keeps the data', async () => {
    const user = userEvent.setup()
    await seedFood('Banana', nutrients(89))
    renderSettings()
    await user.upload(screen.getByLabelText(/Restore from a backup/), new File(['nope'], 'x.json', { type: 'application/json' }))
    expect(await screen.findByText('This file is not a backup from this app.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await foodsRepo.all()).toHaveLength(1)
  })

  it('falls back to a download when the share sheet is not allowed', async () => {
    const user = userEvent.setup()
    Object.assign(navigator, {
      canShare: () => true,
      share: vi.fn(() => Promise.reject(new DOMException('no gesture', 'NotAllowedError'))),
    })
    const create = vi.fn(() => 'blob:backup')
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderSettings()
    await user.click(screen.getByRole('button', { name: /Export a backup/ }))
    expect(await screen.findByText(/Backup saved/)).toBeInTheDocument()
    expect(click).toHaveBeenCalledTimes(1)
    Object.assign(navigator, { canShare: undefined, share: undefined })
  })

  it('offers to export the current data before replacing it', async () => {
    const user = userEvent.setup()
    await seedFood('Rice', nutrients(130))
    const file = new File([await exportAll()], 'gym-backup.json', { type: 'application/json' })
    const create = vi.fn(() => 'blob:backup')
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderSettings()
    await user.upload(screen.getByLabelText(/Restore from a backup/), file)
    const sheet = await screen.findByRole('dialog', { name: 'Replace your data?' })
    await user.click(within(sheet).getByRole('button', { name: 'Export current data first' }))
    expect(create).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog', { name: 'Replace your data?' })).toBeInTheDocument()
  })

  it.each([
    ['current', "You're on the latest version."],
    ['updating', 'A new version is downloading. The app restarts by itself when it is ready.'],
    ['offline', 'No connection. Try again when you are online.'],
    ['unsupported', "Updates aren't available here."],
  ] as const)('shows the %s update status', async (result, text) => {
    const user = userEvent.setup()
    vi.mocked(checkForUpdate).mockResolvedValueOnce(result)
    renderSettings()
    await user.click(screen.getByRole('button', { name: /Check for updates/ }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(requestImmediateApply).toHaveBeenCalled()
    if (result !== 'updating') expect(cancelImmediateApply).toHaveBeenCalled()
  })
})


describe('SettingsPage account', () => {
  it('shows the account section above your data, and the local-only note when not signed in', () => {
    renderSettings()
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toContain('Account')
    expect(headings.indexOf('Account')).toBeLessThan(headings.indexOf('Your data'))
    expect(screen.getByText(/Your data lives only on this phone for now/)).toBeInTheDocument()
  })
})

describe('SettingsPage after the confirmation link', () => {
  it('shows the one-off notice', () => {
    sessionStorage.setItem('gym:auth-landing', 'confirmed')
    renderSettings()
    expect(screen.getByText('Email confirmed. Open the app from your home screen and sign in.')).toBeInTheDocument()
    expect(sessionStorage.getItem('gym:auth-landing')).toBeNull()
  })

  it('explains an expired link', () => {
    sessionStorage.setItem('gym:auth-landing', 'link_error')
    renderSettings()
    expect(
      screen.getByText("That confirmation link has expired or was already used. Try signing in; if it says to confirm, create the account again."),
    ).toBeInTheDocument()
  })
})

describe('SettingsPage name translation switch', () => {
  it('is on by default, explains what is sent, and turns off', async () => {
    localStorage.removeItem('gym:translate-names')
    const user = userEvent.setup()
    renderSettings()
    const sw = screen.getByRole('switch', { name: 'Translate food names to English' })
    expect(sw).toBeChecked()
    expect(screen.getByText(/Food names with Cyrillic letters are sent to MyMemory \(Translated srl, Italy\)/)).toBeInTheDocument()
    await user.click(sw)
    expect(sw).not.toBeChecked()
    expect(localStorage.getItem('gym:translate-names')).toBe('0')
  })
})
