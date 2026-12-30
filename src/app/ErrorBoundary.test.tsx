import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new Error('broken data')
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ErrorBoundary', () => {
  it('shows a way out instead of a blank screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    render(
      <ErrorBoundary onReload={reload}>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Settings' })).toHaveAttribute('href', '#/settings')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalled()
  })

  it('renders children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>Fine</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('Fine')).toBeInTheDocument()
  })

  it('reloads once when a lazy chunk from an old version fails to load', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    sessionStorage.clear()
    const reload = vi.fn()
    function Stale(): never {
      throw new TypeError('Importing a module script failed.')
    }
    const first = render(
      <ErrorBoundary onReload={reload}>
        <Stale />
      </ErrorBoundary>,
    )
    expect(reload).toHaveBeenCalledTimes(1)
    first.unmount()
    render(
      <ErrorBoundary onReload={reload}>
        <Stale />
      </ErrorBoundary>,
    )
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    sessionStorage.clear()
  })
})

