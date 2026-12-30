import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayLog, LogEntry, LoggedSession, Nutrients } from '../../core/types'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { applyRemote } from '../../sync/records'
import { resetDb } from '../../test/db'
import { nutrients } from '../../test/seed'
import { TodayPage } from '../today/TodayPage'
import { CalendarPage } from './CalendarPage'

const LIVE: Nutrients = nutrients(2450, 160, 280, 70, 30)

const extra = (per100: Nutrients, id = 'e1'): LogEntry => ({
  id,
  name: 'Food',
  planned: false,
  ticked: false,
  items: [{ itemId: `${id}-i`, foodId: 'f', foodName: 'Food', grams: 100, per100 }],
})

const back = (done: number, total = 6): LoggedSession => ({
  sessionId: 'back',
  name: 'Back',
  exercises: Array.from({ length: total }, (_, i) => ({ id: `x${i}`, name: `X${i}`, sets: 3, reps: 10, done: i < done })),
})

const day = (date: string, extraFields: Partial<DayLog> = {}): DayLog => ({
  date,
  dayType: 'training',
  entries: [],
  updatedAt: 5,
  touched: true,
  targets: { ...LIVE },
  ...extraFields,
})

async function seed() {
  await db.dayLogs.bulkPut([
    day('2026-12-29', { entries: [extra(nutrients(2380, 164, 271, 66, 20))], session: back(6) }),
    // Today's snapshot is stale on purpose: the calendar must use the live targets, like Today.
    day('2026-12-30', { entries: [extra(nutrients(1200, 80, 120, 40))], targets: nutrients(9999) }),
    day('2026-12-10', { entries: [extra(nutrients(3000))] }),
    day('2026-12-11', { entries: [extra(nutrients(1000))] }),
    day('2026-12-14', { entries: [extra(nutrients(2400))], session: back(0) }),
    day('2026-12-15', { dayType: 'rest', entries: [extra(nutrients(2100))], targets: nutrients(2150, 150, 220, 70, 30) }),
    day('2026-11-20', { entries: [extra(nutrients(2450))] }),
  ])
}

function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}

function renderAt(url = '/calendar') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/" element={<p>Today tab</p>} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/calendar/:date" element={<p>Full day</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const cell = (name: string | RegExp) => screen.findByRole('button', { name })
const card = () => screen.getByTestId('day-card')
const figure = (text: string) => within(card()).getByText((_, el) => el?.textContent === text && el.tagName === 'SPAN')

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 30, 10, 0))
  await seed()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('CalendarPage month grid', () => {
  it('opens on the current month with today selected', async () => {
    renderAt()
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    const today = await cell('30 December, so far 1,200 of 2,450 kcal, under')
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(today).toHaveAttribute('aria-current', 'date')
    expect(within(card()).getByText('Wed 30 Dec')).toBeInTheDocument()
  })

  it('colours each day by its band and marks training days', async () => {
    renderAt()
    expect(await cell(/^29 December/)).toHaveAttribute('data-band', 'on')
    expect(await cell(/^29 December/)).toHaveClass('bg-band-on')
    expect(await cell(/^10 December/)).toHaveClass('bg-band-over')
    expect(await cell(/^11 December/)).toHaveClass('bg-band-under')
    expect(await cell(/^12 December/)).toHaveClass('bg-band-none')
    expect(within(await cell(/^29 December/)).getByTestId('trained')).toBeInTheDocument()
    // A session with nothing done is not "trained".
    expect(within(await cell(/^14 December/)).queryByTestId('trained')).not.toBeInTheDocument()
  })

  it('names each day in words, not only by colour', async () => {
    renderAt()
    expect(await cell('29 December, 2,380 of 2,450 kcal, on target, trained')).toBeInTheDocument()
    expect(await cell('12 December, not logged')).toBeInTheDocument()
    expect(await cell('31 December, upcoming')).toBeDisabled()
    expect(screen.getByText('on target')).toBeInTheDocument()
    expect(screen.getByText('not logged')).toBeInTheDocument()
  })

  it('the day card shows X of Y for kcal, protein, carbs and fat, and the session', async () => {
    const user = userEvent.setup()
    renderAt()
    await user.click(await cell(/^29 December/))
    expect(within(card()).getByText('Tue 29 Dec')).toBeInTheDocument()
    expect(within(card()).getByText('Back · 6 of 6 done')).toBeInTheDocument()
    expect(figure('2,380 of 2,450 kcal')).toBeInTheDocument()
    expect(figure('164 of 160 g protein')).toBeInTheDocument()
    expect(within(card()).getByText('160', { selector: 'b' })).toBeInTheDocument()
    expect(figure('271 of 280 g carbs')).toBeInTheDocument()
    expect(figure('66 of 70 g fat')).toBeInTheDocument()
    expect(within(card()).queryByText(/fibre/)).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/calendar?m=2026-12&d=2026-12-29')
  })

  it('the card title says Training or Rest on a day without a session, and Nothing logged without a day', async () => {
    const user = userEvent.setup()
    renderAt()
    await user.click(await cell(/^10 December/))
    expect(within(card()).getByText('Training')).toBeInTheDocument()
    await user.click(await cell(/^15 December/))
    expect(within(card()).getByText('Rest')).toBeInTheDocument()
    expect(figure('2,100 of 2,150 kcal')).toBeInTheDocument()
    await user.click(await cell(/^12 December/))
    expect(within(card()).getByText('Nothing logged')).toBeInTheDocument()
  })

  it('today\'s card uses the same live targets as the Today screen', async () => {
    renderAt()
    await cell(/^30 December/)
    expect(figure('1,200 of 2,450 kcal')).toBeInTheDocument()
    render(
      <MemoryRouter>
        <TodayPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText(/1,200 eaten of 2,450/)).toBeInTheDocument()
  })

  it('tapping the selected day, or the card, opens the full day; for today, the Today tab', async () => {
    const user = userEvent.setup()
    renderAt()
    await user.click(await cell(/^29 December/))
    await user.click(await cell(/^29 December/))
    expect(await screen.findByText('Full day')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/calendar/2026-12-29')
  })

  it('tapping the card opens the day', async () => {
    const user = userEvent.setup()
    renderAt('/calendar?m=2026-12&d=2026-12-29')
    await cell(/^29 December/)
    await user.click(within(card()).getByRole('button', { name: /Open Tuesday 29 December/ }))
    expect(await screen.findByText('Full day')).toBeInTheDocument()
  })

  it('today\'s card opens the Today tab', async () => {
    const user = userEvent.setup()
    renderAt()
    await cell(/^30 December/)
    await user.click(within(card()).getByRole('button', { name: /Open Wednesday 30 December/ }))
    expect(await screen.findByText('Today tab')).toBeInTheDocument()
  })
})

describe('CalendarPage months', () => {
  it('› stops at the current month, and future days are disabled', async () => {
    renderAt()
    expect(await screen.findByRole('button', { name: 'Next month' })).toHaveAttribute('aria-disabled', 'true')
    expect(await cell('31 December, upcoming')).toBeDisabled()
  })

  it('› onto the current month keeps focus on it, and does nothing more', async () => {
    const user = userEvent.setup()
    renderAt('/calendar?m=2026-11')
    const next = await screen.findByRole('button', { name: 'Next month' })
    await user.click(next)
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    expect(next).toHaveFocus()
    expect(next).toHaveAttribute('aria-disabled', 'true')
    await user.click(next)
    expect(screen.getByTestId('where')).toHaveTextContent('/calendar?m=2026-12')
  })

  it('the grid is a group named after the month', async () => {
    renderAt()
    await cell(/^29 December/)
    const grid = screen.getByRole('group', { name: 'December 2026' })
    expect(within(grid).getAllByRole('button')).toHaveLength(31)
  })

  it('while the next month loads, the grid keeps its shape with blank cells', async () => {
    const user = userEvent.setup()
    renderAt()
    await cell(/^29 December/)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const real = dayLogsRepo.range.bind(dayLogsRepo)
    const spy = vi.spyOn(dayLogsRepo, 'range').mockImplementation(async (a, b) => {
      await gate
      return real(a, b)
    })
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    const grid = await screen.findByRole('group', { name: 'November 2026' })
    expect(within(grid).getAllByTestId('loading-cell')).toHaveLength(30)
    release()
    expect(await cell(/^20 November/)).toBeInTheDocument()
    expect(within(grid).queryAllByTestId('loading-cell')).toHaveLength(0)
    spy.mockRestore()
  })

  it('drops a day from the URL that can never be selected', async () => {
    renderAt('/calendar?m=2026-12&d=2027-03-01')
    expect(await cell(/^30 December/)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/calendar\?m=2026-12$/)
  })

  it('drops a day that is not a date', async () => {
    renderAt('/calendar?m=2026-11&d=2026-02-31')
    await cell(/^20 November/)
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/calendar\?m=2026-11$/)
  })

  it('re-reads today when the app comes back into view', async () => {
    renderAt()
    expect(await cell('31 December, upcoming')).toBeDisabled()
    vi.setSystemTime(new Date(2026, 11, 31, 8, 0))
    act(() => {
      fireEvent(document, new Event('visibilitychange'))
    })
    const today = await cell('31 December, not logged')
    expect(today).toBeEnabled()
    expect(today).toHaveAttribute('aria-current', 'date')
  })

  it('going back a month and back again keeps the selection', async () => {
    const user = userEvent.setup()
    renderAt()
    await user.click(await cell(/^29 December/))
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(await screen.findByText('November 2026')).toBeInTheDocument()
    expect(await cell('20 November, 2,450 of 2,450 kcal, on target')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('day-card')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(await cell(/^29 December/)).toHaveAttribute('aria-pressed', 'true')
  })

  it('a month in the future, or not a month at all, opens the current month', async () => {
    renderAt('/calendar?m=2027-05')
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/calendar?m=2026-12')
  })

  it('clamps nonsense in the URL too', async () => {
    renderAt('/calendar?m=banana&d=2026-12-29')
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    expect(await cell(/^29 December/)).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('CalendarPage and sync', () => {
  it('a remote change recolours a day of the visible month', async () => {
    renderAt()
    expect(await cell('12 December, not logged')).toBeInTheDocument()
    await applyRemote([{ kind: 'dayLog', id: '2026-12-12', data: day('2026-12-12', { entries: [extra(nutrients(2400))] }), updatedAt: 50 }])
    expect(await cell('12 December, 2,400 of 2,450 kcal, on target')).toHaveClass('bg-band-on')
  })

  it('a day changed in another month does not reload this one', async () => {
    renderAt()
    await cell(/^12 December/)
    const spy = vi.spyOn(dayLogsRepo, 'range')
    await applyRemote([{ kind: 'dayLog', id: '2026-11-12', data: day('2026-11-12', { entries: [extra(nutrients(2400))] }), updatedAt: 50 }])
    await new Promise((r) => setTimeout(r, 50))
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('a remote day-type change moves today\'s target', async () => {
    renderAt()
    await cell(/^30 December/)
    const training = await dayTypesRepo.get('training')
    await applyRemote([{ kind: 'dayType', id: 'training', data: { ...training, targets: nutrients(2000, 160, 200, 60, 30) }, updatedAt: 50 }])
    expect(await cell('30 December, so far 1,200 of 2,000 kcal, under')).toBeInTheDocument()
  })
})
