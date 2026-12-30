import { useEffect, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'

const HOLD_MS = 350
/** Moving further than this before the hold completes means the owner is scrolling. */
const SLOP_PX = 8
/** How long after a drop its trailing click is ignored. */
const SWALLOW_MS = 400

type Press = {
  index: number
  pointerId: number
  x: number
  y: number
  timer: ReturnType<typeof setTimeout>
  target: Element
  active: boolean
  /** Row rectangles cached when the drag starts; hit-testing uses clientY only. */
  rects: { index: number; top: number; bottom: number }[]
}

type View = { dragging: number | null; over: number | null }

/**
 * Press and hold a row's handle, drag it up or down onto another row, release to swap the two.
 * - Before the hold completes the page scrolls normally (rows keep `touch-action: pan-y`); moving
 *   more than 8 px cancels the press.
 * - While dragging, a non-passive `touchmove` listener (registered once, up front) stops iOS from
 *   scrolling the page.
 * - Releasing on the starting row, outside the list, Escape or a `pointercancel` cancels.
 * - The click that follows a drop is swallowed, so it doesn't also open the row.
 */
export function useDragSwap(count: number, onSwap: (from: number, to: number) => void) {
  const [view, setView] = useState<View>({ dragging: null, over: null })
  // One controller for the hook's lifetime, so the window listeners it adds are the same
  // functions it removes.
  const [c] = useState(() => controller(setView))
  useEffect(() => c.update(count, onSwap))
  useEffect(() => c.mount(), [c])

  function bind(index: number) {
    return {
      row: {
        'data-index': index,
        'data-dragging': view.dragging === index ? true : undefined,
        'data-over': view.over === index && view.dragging !== null && view.dragging !== index ? true : undefined,
        ref: (el: HTMLElement | null) => c.register(index, el),
        onClickCapture: (e: ReactMouseEvent) => {
          if (c.takeSwallow()) {
            e.preventDefault()
            e.stopPropagation()
          }
        },
        onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
      },
      handle: {
        onPointerDown: (e: ReactPointerEvent) => c.down(index, e),
      },
    }
  }

  return { bind, dragging: view.dragging, over: view.over }
}

function controller(setView: (v: View) => void) {
  const latest = { current: { count: 0, onSwap: (_from: number, _to: number) => {} } }
  let press: Press | null = null
  let swallowUntil = 0
  const rows = new Map<number, HTMLElement>()

  const blockScroll = (e: TouchEvent) => {
    if (press?.active) e.preventDefault()
  }

  function end() {
    const p = press
    press = null
    if (p) {
      clearTimeout(p.timer)
      try {
        ;(p.target as HTMLElement).releasePointerCapture?.(p.pointerId)
      } catch {
        // wasn't captured
      }
    }
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', onCancel, true)
    window.removeEventListener('keydown', onKey, true)
    setView({ dragging: null, over: null })
  }

  function hit(clientY: number): number | null {
    return press?.rects.find((r) => clientY >= r.top && clientY < r.bottom)?.index ?? null
  }

  function activate() {
    const p = press
    if (!p) return
    p.active = true
    p.rects = [...rows.entries()]
      .filter(([i]) => i < latest.current.count)
      .map(([index, el]) => {
        const r = el.getBoundingClientRect()
        return { index, top: r.top, bottom: r.bottom }
      })
    try {
      ;(p.target as HTMLElement).setPointerCapture?.(p.pointerId)
    } catch {
      // Some browsers refuse capture for this pointer; the window listeners still follow it.
    }
    navigator.vibrate?.(10)
    setView({ dragging: p.index, over: p.index })
  }

  function onMove(e: PointerEvent) {
    const p = press
    if (!p || e.pointerId !== p.pointerId) return
    if (!p.active) {
      if (Math.abs(e.clientY - p.y) > SLOP_PX || Math.abs(e.clientX - p.x) > SLOP_PX) end()
      return
    }
    e.preventDefault()
    setView({ dragging: p.index, over: hit(e.clientY) })
  }

  function onUp(e: PointerEvent) {
    const p = press
    if (!p || e.pointerId !== p.pointerId) return
    if (p.active) {
      // A drop (even a cancelled one) is followed by a click on the handle: don't open the row.
      swallowUntil = Date.now() + SWALLOW_MS
      const target = hit(e.clientY)
      end()
      if (target !== null && target !== p.index) latest.current.onSwap(p.index, target)
      return
    }
    end()
  }

  function onCancel(e: PointerEvent) {
    if (press && e.pointerId === press.pointerId) end()
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !press) return
    e.preventDefault()
    if (press.active) swallowUntil = Date.now() + SWALLOW_MS
    end()
  }

  return {
    end,
    /**
     * Registers the scroll blocker once, up front: iOS ignores preventDefault from a touchmove
     * listener added in the middle of a gesture. It's non-passive and added by hand (React's
     * onTouchMove is passive), and only acts while a drag is active. Returns the cleanup.
     */
    mount() {
      document.addEventListener('touchmove', blockScroll, { passive: false })
      return () => {
        end()
        document.removeEventListener('touchmove', blockScroll)
      }
    },
    update(count: number, onSwap: (from: number, to: number) => void) {
      latest.current = { count, onSwap }
    },
    register(index: number, el: HTMLElement | null) {
      if (el) rows.set(index, el)
      else rows.delete(index)
    },
    takeSwallow(): boolean {
      const yes = Date.now() < swallowUntil
      swallowUntil = 0
      return yes
    },
    down(index: number, e: ReactPointerEvent) {
      if (e.button !== 0 || press) return
      press = {
        index,
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        target: e.currentTarget,
        active: false,
        rects: [],
        timer: setTimeout(activate, HOLD_MS),
      }
      window.addEventListener('pointermove', onMove, true)
      window.addEventListener('pointerup', onUp, true)
      window.addEventListener('pointercancel', onCancel, true)
      window.addEventListener('keydown', onKey, true)
    },
  }
}
