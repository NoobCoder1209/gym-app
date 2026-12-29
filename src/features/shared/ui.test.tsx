import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Sheet } from './ui'

describe('Sheet', () => {
  it('focuses the first control and has a close button', async () => {
    const onClose = vi.fn()
    render(
      <Sheet label="Test sheet" onClose={onClose}>
        <button type="button">First</button>
        <button type="button">Second</button>
      </Sheet>,
    )
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
