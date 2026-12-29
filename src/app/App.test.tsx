import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from './App'

describe('App', () => {
  it('renders five tabs and Today by default', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    for (const name of ['Today', 'Calendar', 'Scan', 'Plan', 'Settings']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('heading', { name: 'Today' })).toBeVisible()
  })
})
