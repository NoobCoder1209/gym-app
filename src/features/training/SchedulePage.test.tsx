import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TrainingSession } from '../../core/types'
import { dayLogsRepo } from '../../db/dayLogs'
import { scheduleRepo } from '../../db/schedule'
import { sessionsRepo } from '../../db/sessions'
import { applyRemote } from '../../sync/records'
import { resetDb } from '../../test/db'
import { SchedulePage } from './SchedulePage'

const ROW = 60
const y = (i: number) => 100 + i * ROW + ROW / 2

function stubLayout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const i = Number(this.closest('[data-index]')?.getAttribute('data-index') ?? -1)
    const top = 100 + i * ROW
    return { top, bottom: top + ROW, left: 0, right: 300, width: 300, height: ROW, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  })
  HTMLElement.prototype.setPointerCapture = vi.fn()
  HTMLElement.prototype.releasePointerCapture = vi.fn()
}

const ex = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, name: `Exercise ${i}`, sets: 3, reps: 10 }))

let s: Record<string, TrainingSession> = {}

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 29, 9, 0)) // Tuesday
  stubLayout()
  s = {}
  for (const [name, count] of [['Chest', 6], ['Back', 6], ['Legs', 5], ['Arms', 4]] as const) {
    s[name] = await sessionsRepo.put({ name, exercises: ex(count) })
  }
  // Mon Chest, Tue Back, Wed rest, Thu Legs, Fri Arms, Sat rest, Sun rest
  for (const [i, name] of [[0, 'Chest'], [1, 'Back'], [3, 'Legs'], [4, 'Arms']] as const) await scheduleRepo.setDay(i, s[name].id)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function renderPage() {
  return render(
    <MemoryRouter>
      <SchedulePage />
    </MemoryRouter>,
  )
}

const days = async () => (await scheduleRepo.get()).days

describe('SchedulePage', () => {
  it('lists the week, Monday first, with today marked', async () => {
    renderPage()
    expect(await screen.findByRole('button', { name: 'Monday, Chest, 6 exercises' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tuesday, today, Back, 6 exercises' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Wednesday, Rest' })).toBeInTheDocument()
    expect(screen.getByText('Hold and drag to swap days, or tap a day to change it')).toBeInTheDocument()
    expect(screen.getAllByText('2,450 kcal')).toHaveLength(4)
    expect(screen.getAllByText('2,150 kcal')).toHaveLength(3)
  })

  it('hold Monday, drag onto Thursday, release: the two days swap and it persists', async () => {
    renderPage()
    const monday = await screen.findByRole('button', { name: 'Monday, Chest, 6 exercises' })
    // Timers are faked only for the hold, once the page has loaded.
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0))
    const chip = within(monday).getByText('Chest')
    fireEvent.pointerDown(chip, { pointerId: 1, clientX: 50, clientY: y(0), button: 0 })
    act(() => vi.advanceTimersByTime(400))
    fireEvent.pointerMove(chip, { pointerId: 1, clientX: 50, clientY: y(3) })
    fireEvent.pointerUp(chip, { pointerId: 1, clientX: 50, clientY: y(3) })
    // The browser sends a click after the pointerup; it must not open the day's sheet.
    fireEvent.click(chip)
    vi.useRealTimers()
    await vi.waitFor(async () => expect((await days())[0]).toBe(s.Legs.id))
    expect((await days())[3]).toBe(s.Chest.id)
    expect(await screen.findByRole('button', { name: 'Monday, Legs, 5 exercises' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Monday is now Legs, Thursday is now Chest')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // A plain tap afterwards does open it.
    fireEvent.click(screen.getByRole('button', { name: 'Monday, Legs, 5 exercises' }))
    expect(screen.getByRole('dialog', { name: 'Monday' })).toBeInTheDocument()
  })

  it('tap Wednesday and pick Back sets Wednesday', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Wednesday, Rest' }))
    const sheet = screen.getByRole('dialog', { name: 'Wednesday' })
    await user.click(within(sheet).getByRole('button', { name: /^Back/ }))
    await vi.waitFor(async () => expect((await days())[2]).toBe(s.Back.id))
    expect(await screen.findByRole('button', { name: 'Wednesday, Back, 6 exercises' })).toBeInTheDocument()
    // Focus goes back to the row.
    expect(screen.getByRole('button', { name: 'Wednesday, Back, 6 exercises' })).toHaveFocus()
  })

  it('"Swap with…" Sunday swaps the two days, and shows what each day has', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Monday, Chest, 6 exercises' }))
    const sheet = screen.getByRole('dialog', { name: 'Monday' })
    expect(within(sheet).getByRole('button', { name: 'Swap with Thursday, Legs' })).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Swap with Sunday, Rest' }))
    await vi.waitFor(async () => expect((await days())[6]).toBe(s.Chest.id))
    expect((await days())[0]).toBeNull()
  })

  it('shows a deleted session as rest', async () => {
    await sessionsRepo.remove(s.Legs.id)
    renderPage()
    expect(await screen.findByRole('button', { name: 'Thursday, Rest (session deleted)' })).toBeInTheDocument()
  })

  it('reloads when the week changes on another device', async () => {
    renderPage()
    await screen.findByRole('button', { name: 'Monday, Chest, 6 exercises' })
    const week = await scheduleRepo.get()
    await act(async () => {
      await applyRemote([{ kind: 'schedule', id: 'week', data: { ...week, days: [s.Arms.id, ...week.days.slice(1)] }, updatedAt: week.updatedAt + 1000 }])
    })
    expect(await screen.findByRole('button', { name: 'Monday, Arms, 4 exercises' })).toBeInTheDocument()
  })

  it('offers to apply a change of today to a day already started', async () => {
    const user = userEvent.setup()
    // Today (Tuesday) was started as Back.
    await dayLogsRepo.put({
      date: '2026-12-29',
      dayType: 'training',
      entries: [],
      updatedAt: 1,
      touched: true,
      session: { sessionId: s.Back.id, name: 'Back', exercises: [] },
    })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Tuesday, today, Back, 6 exercises' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Tuesday' })).getByRole('button', { name: /^Legs/ }))
    expect(await screen.findByText("Today's log already started with Back. Apply Legs to today?")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Apply to today' }))
    await vi.waitFor(async () => expect((await dayLogsRepo.get('2026-12-29'))?.session?.sessionId).toBe(s.Legs.id))
  })

  it('clears the today toast when a later change matches today again', async () => {
    const user = userEvent.setup()
    await dayLogsRepo.put({
      date: '2026-12-29',
      dayType: 'training',
      entries: [],
      updatedAt: 1,
      touched: true,
      session: { sessionId: s.Back.id, name: 'Back', exercises: [] },
    })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Tuesday, today, Back, 6 exercises' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Tuesday' })).getByRole('button', { name: 'Swap with Thursday, Legs' }))
    expect(await screen.findByText(/Today's log already started/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Tuesday, today, Legs, 5 exercises' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Tuesday' })).getByRole('button', { name: 'Swap with Thursday, Back' }))
    await vi.waitFor(() => expect(screen.queryByText(/Today's log already started/)).not.toBeInTheDocument())
  })

  it('shows a week that was never set as "Not set", with a hint', async () => {
    await resetDb()
    await sessionsRepo.put({ name: 'Back', exercises: ex(6) })
    renderPage()
    expect(await screen.findByText("Set each day's session. Until then every day is a training day.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Monday, Not set' })).toBeInTheDocument()
    expect(screen.getAllByText('Not set')).toHaveLength(7)
    expect(screen.getAllByText('2,450 kcal')).toHaveLength(7)
  })

  it('an offer made before midnight does nothing when applied after it', async () => {
    const user = userEvent.setup()
    await dayLogsRepo.put({
      date: '2026-12-29',
      dayType: 'training',
      entries: [],
      updatedAt: 1,
      touched: true,
      session: { sessionId: s.Back.id, name: 'Back', exercises: [] },
    })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Tuesday, today, Back, 6 exercises' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Tuesday' })).getByRole('button', { name: /^Legs/ }))
    expect(await screen.findByText(/Today's log already started/)).toBeInTheDocument()

    vi.setSystemTime(new Date(2026, 11, 30, 0, 5)) // past midnight: "today" is Wednesday now
    const wednesday = { date: '2026-12-30', dayType: 'rest' as const, entries: [], updatedAt: 2, touched: true as const }
    await dayLogsRepo.put(wednesday)
    const before = await dayLogsRepo.get('2026-12-30')
    await user.click(screen.getByRole('button', { name: 'Apply to today' }))
    await vi.waitFor(() => expect(screen.queryByText(/Today's log already started/)).not.toBeInTheDocument())
    // Neither Tuesday (no longer today) nor Wednesday (the offer wasn't about it) is written.
    expect((await dayLogsRepo.get('2026-12-29'))?.session?.sessionId).toBe(s.Back.id)
    expect(await dayLogsRepo.get('2026-12-30')).toEqual(before)
  })
})

