import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayLog, LogEntry, Nutrients } from '../../core/types'
import { db } from '../../db/db'
import { resetDb } from '../../test/db'
import { nutrients } from '../../test/seed'
import { DayPage } from './DayPage'

const entry = (id: string, name: string, per100: Nutrients, extra: Partial<LogEntry> = {}): LogEntry => ({
  id,
  name,
  planned: true,
  ticked: true,
  items: [{ itemId: `${id}-i`, foodId: 'f', foodName: name, grams: 100, per100 }],
  ...extra,
})

const pastDay: DayLog = {
  date: '2026-12-29',
  dayType: 'training',
  updatedAt: 5,
  touched: true,
  targets: nutrients(2450, 160, 280, 70, 30),
  entries: [
    entry('b', 'Breakfast', nutrients(800, 50, 100, 20, 8)),
    entry('l', 'Lunch', nutrients(1200, 84, 121, 36, 10)),
    entry('d', 'Dinner', nutrients(600, 30, 50, 10, 5), { ticked: false }),
    entry('s', 'Protein bar', nutrients(380, 30, 50, 10, 2), { planned: false, ticked: false }),
  ],
  session: {
    sessionId: 'back',
    name: 'Back',
    exercises: [
      { id: 'x1', name: 'Pull-ups', sets: 4, reps: 8, done: true },
      { id: 'x2', name: 'Rows', sets: 3, reps: 10, done: true },
      { id: 'x3', name: 'Curls', sets: 3, reps: 12, done: false },
    ],
  },
}

function renderAt(date: string) {
  render(
    <MemoryRouter initialEntries={[`/calendar/${date}`]}>
      <Routes>
        <Route path="/" element={<p>Today tab</p>} />
        <Route path="/calendar" element={<p>Calendar month</p>} />
        <Route path="/calendar/:date" element={<DayPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DayPage', () => {
  it('shows a past day read-only: hero, macros with fibre, static meals and the training done', async () => {
    await db.dayLogs.put(pastDay)
    renderAt('2026-12-29')
    expect(await screen.findByRole('heading', { name: 'Tuesday 29 December' })).toBeInTheDocument()
    expect(screen.getByTestId('hero')).toHaveTextContent('2,380 of 2,450 kcal')
    expect(screen.getByText('164 g')).toBeInTheDocument()
    expect(screen.getByText('of 30 fibre')).toBeInTheDocument()

    const meals = screen.getByRole('list', { name: 'Meals' })
    const rows = within(meals).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Breakfast'),
      expect.stringContaining('Lunch'),
      expect.stringContaining('Dinner'),
      expect.stringContaining('Protein bar'),
    ])
    expect(within(rows[0]).getByText('eaten')).toHaveClass('sr-only')
    expect(within(rows[2]).getByText('not eaten')).toHaveClass('sr-only')
    expect(within(rows[3]).getByText('extra')).toHaveClass('sr-only')

    const training = screen.getByTestId('training')
    expect(within(training).getByText('Back')).toBeInTheDocument()
    expect(within(training).getByText('2 of 3 done')).toBeInTheDocument()
    expect(within(training).getByText('Pull-ups')).toBeInTheDocument()

    // Nothing to change: no buttons, no checkboxes. Only the link back.
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    expect(screen.getByRole('link', { name: /Calendar/ })).toHaveAttribute('href', '/calendar?m=2026-12&d=2026-12-29')
  })

  it('opens today on the Today tab instead', async () => {
    renderAt('2026-12-30')
    expect(await screen.findByText('Today tab')).toBeInTheDocument()
  })

  it('a date that does not exist says so, with a way back', async () => {
    renderAt('2026-02-31')
    expect(await screen.findByText("That day doesn't exist.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Calendar/ })).toHaveAttribute('href', '/calendar')
  })

  it('a future date has not happened yet', async () => {
    renderAt('2027-01-04')
    expect(await screen.findByText("That day hasn't happened yet.")).toBeInTheDocument()
  })

  it('a day with no log has nothing logged, and Back still returns to that day', async () => {
    renderAt('2026-12-12')
    expect(await screen.findByText('Nothing logged on this day.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Calendar/ })).toHaveAttribute('href', '/calendar?m=2026-12&d=2026-12-12')
  })

  it('a deleted day is treated as missing', async () => {
    await db.dayLogs.put({ ...pastDay, deletedAt: 9 })
    renderAt('2026-12-29')
    expect(await screen.findByText('Nothing logged on this day.')).toBeInTheDocument()
  })

  it('a day with only unticked planned meals shows them unticked, with 0 of the target', async () => {
    await db.dayLogs.put({ ...pastDay, session: undefined, entries: pastDay.entries.slice(0, 2).map((e) => ({ ...e, ticked: false })) })
    renderAt('2026-12-29')
    expect(await screen.findByTestId('hero')).toHaveTextContent('0 of 2,450 kcal')
    expect(screen.getAllByText('not eaten')).toHaveLength(2)
    expect(within(screen.getByTestId('training')).getByText('No session')).toBeInTheDocument()
  })

  it('an old day without a targets snapshot uses the current targets', async () => {
    await db.dayLogs.put({ ...pastDay, dayType: 'rest', targets: undefined, session: undefined })
    renderAt('2026-12-29')
    expect(await screen.findByTestId('hero')).toHaveTextContent('2,380 of 2,150 kcal')
    expect(within(screen.getByTestId('training')).getByText('Rest day')).toBeInTheDocument()
  })
})
