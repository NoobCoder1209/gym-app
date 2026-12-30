import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDragSwap } from './useDragSwap'

const ROW = 60

/** Rows stacked 60 px apart, as the browser would lay them out. */
function stubLayout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const i = Number(this.closest('[data-index]')?.getAttribute('data-index') ?? -1)
    const top = 100 + i * ROW
    return { top, bottom: top + ROW, left: 0, right: 300, width: 300, height: ROW, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  })
  HTMLElement.prototype.setPointerCapture = vi.fn()
  HTMLElement.prototype.releasePointerCapture = vi.fn()
}

function List({ onSwap, onTap }: { onSwap: (a: number, b: number) => void; onTap: (i: number) => void }) {
  const drag = useDragSwap(7, onSwap)
  return (
    <ul>
      {Array.from({ length: 7 }, (_, i) => {
        const { handle, row } = drag.bind(i)
        return (
          <li key={i} {...row}>
            <button type="button" onClick={() => onTap(i)}>
              Day {i}
              <span {...handle}>chip {i}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const y = (i: number) => 100 + i * ROW + ROW / 2

beforeEach(() => {
  vi.useFakeTimers()
  stubLayout()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function setup() {
  const onSwap = vi.fn()
  const onTap = vi.fn()
  render(<List onSwap={onSwap} onTap={onTap} />)
  return { onSwap, onTap, chip: (i: number) => screen.getByText(`chip ${i}`), li: (i: number) => screen.getByText(`Day ${i}`, { exact: false }).closest('li')! }
}

function press(el: Element, clientY: number) {
  fireEvent.pointerDown(el, { pointerId: 1, clientX: 50, clientY, button: 0, isPrimary: true })
}

describe('useDragSwap', () => {
  it('long-press, move over another row and release swaps the two', () => {
    const { onSwap, onTap, chip, li } = setup()
    press(chip(0), y(0))
    act(() => vi.advanceTimersByTime(400))
    expect(li(0)).toHaveAttribute('data-dragging')
    fireEvent.pointerMove(chip(0), { pointerId: 1, clientX: 50, clientY: y(3) })
    expect(li(3)).toHaveAttribute('data-over')
    fireEvent.pointerUp(chip(0), { pointerId: 1, clientX: 50, clientY: y(3) })
    expect(onSwap).toHaveBeenCalledWith(0, 3)
    // The click that follows the drop is swallowed.
    fireEvent.click(chip(0))
    expect(onTap).not.toHaveBeenCalled()
    expect(li(0)).not.toHaveAttribute('data-dragging')
  })

  it('a quick swipe scrolls: moving before the press activates cancels it', () => {
    const { onSwap, chip, li } = setup()
    press(chip(0), y(0))
    act(() => vi.advanceTimersByTime(100))
    fireEvent.pointerMove(chip(0), { pointerId: 1, clientX: 50, clientY: y(0) + 20 })
    act(() => vi.advanceTimersByTime(400))
    expect(li(0)).not.toHaveAttribute('data-dragging')
    fireEvent.pointerUp(chip(0), { pointerId: 1, clientX: 50, clientY: y(0) + 20 })
    expect(onSwap).not.toHaveBeenCalled()
  })

  it('releasing on the starting row changes nothing', () => {
    const { onSwap, chip } = setup()
    press(chip(2), y(2))
    act(() => vi.advanceTimersByTime(400))
    fireEvent.pointerMove(chip(2), { pointerId: 1, clientX: 50, clientY: y(2) + 5 })
    fireEvent.pointerUp(chip(2), { pointerId: 1, clientX: 50, clientY: y(2) + 5 })
    expect(onSwap).not.toHaveBeenCalled()
  })

  it('dropping outside the list cancels', () => {
    const { onSwap, chip } = setup()
    press(chip(1), y(1))
    act(() => vi.advanceTimersByTime(400))
    fireEvent.pointerMove(chip(1), { pointerId: 1, clientX: 50, clientY: 2000 })
    fireEvent.pointerUp(chip(1), { pointerId: 1, clientX: 50, clientY: 2000 })
    expect(onSwap).not.toHaveBeenCalled()
  })

  it('Escape or a pointercancel during a drag cancels it', () => {
    const { onSwap, chip, li } = setup()
    press(chip(0), y(0))
    act(() => vi.advanceTimersByTime(400))
    fireEvent.pointerMove(chip(0), { pointerId: 1, clientX: 50, clientY: y(4) })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(li(0)).not.toHaveAttribute('data-dragging')
    fireEvent.pointerUp(chip(0), { pointerId: 1, clientX: 50, clientY: y(4) })
    expect(onSwap).not.toHaveBeenCalled()

    press(chip(0), y(0))
    act(() => vi.advanceTimersByTime(400))
    fireEvent.pointerMove(chip(0), { pointerId: 1, clientX: 50, clientY: y(4) })
    fireEvent.pointerCancel(chip(0), { pointerId: 1 })
    fireEvent.pointerUp(chip(0), { pointerId: 1, clientX: 50, clientY: y(4) })
    expect(onSwap).not.toHaveBeenCalled()
  })

  it('registers one non-passive touchmove listener up front, and only blocks scrolling while dragging', () => {
    // iOS ignores preventDefault from a touchmove listener added in the middle of a gesture.
    const add = vi.spyOn(document, 'addEventListener')
    const { chip } = setup()
    const registered = add.mock.calls.filter(([type]) => type === 'touchmove')
    expect(registered).toHaveLength(1)
    expect(registered[0][2]).toEqual({ passive: false })

    const before = new Event('touchmove', { cancelable: true })
    document.dispatchEvent(before)
    expect(before.defaultPrevented).toBe(false)
    press(chip(0), y(0))
    act(() => vi.advanceTimersByTime(100))
    const pressing = new Event('touchmove', { cancelable: true })
    document.dispatchEvent(pressing)
    expect(pressing.defaultPrevented).toBe(false)
    act(() => vi.advanceTimersByTime(300))
    const during = new Event('touchmove', { cancelable: true })
    document.dispatchEvent(during)
    expect(during.defaultPrevented).toBe(true)
    fireEvent.pointerUp(chip(0), { pointerId: 1, clientX: 50, clientY: y(0) })
    const after = new Event('touchmove', { cancelable: true })
    document.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
    // Activation adds nothing new.
    expect(add.mock.calls.filter(([type]) => type === 'touchmove')).toHaveLength(1)
  })

  it('removes the touchmove listener on unmount', () => {
    const remove = vi.spyOn(document, 'removeEventListener')
    const onSwap = vi.fn()
    const { unmount } = render(<List onSwap={onSwap} onTap={vi.fn()} />)
    unmount()
    expect(remove.mock.calls.some(([type]) => type === 'touchmove')).toBe(true)
  })

  it('a plain tap still clicks', () => {
    const { onTap, onSwap, chip } = setup()
    press(chip(5), y(5))
    act(() => vi.advanceTimersByTime(100))
    fireEvent.pointerUp(chip(5), { pointerId: 1, clientX: 50, clientY: y(5) })
    fireEvent.click(chip(5))
    expect(onTap).toHaveBeenCalledWith(5)
    expect(onSwap).not.toHaveBeenCalled()
  })

  it('a press survives setPointerCapture throwing', () => {
    HTMLElement.prototype.setPointerCapture = vi.fn(() => {
      throw new Error('InvalidPointerId')
    })
    const { onSwap, chip } = setup()
    press(chip(0), y(0))
    act(() => vi.advanceTimersByTime(400))
    fireEvent.pointerMove(chip(0), { pointerId: 1, clientX: 50, clientY: y(6) })
    fireEvent.pointerUp(chip(0), { pointerId: 1, clientX: 50, clientY: y(6) })
    expect(onSwap).toHaveBeenCalledWith(0, 6)
  })
})
