import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dayLogsRepo } from '../../db/dayLogs'
import { scheduleRepo } from '../../db/schedule'
import { sessionsRepo } from '../../db/sessions'
import { resetDb } from '../../test/db'
import { TodayPage } from '../today/TodayPage'
import { TrainingPage } from './TrainingPage'

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 29, 9, 0)) // Tuesday
})
afterEach(() => vi.useRealTimers())

const names = ['Lat pulldown', 'Barbell row', 'Seated cable row', 'Deadlift', 'Face pull', 'Back extension']

async function seedBack() {
  const back = await sessionsRepo.put({
    name: 'Back',
    exercises: names.map((name, i) => ({ id: `e${i}`, name, sets: i === 1 ? 4 : 3, reps: i === 1 ? 8 : 10 })),
  })
  await scheduleRepo.setDay(1, back.id)
  return back
}

function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<TodayPage />} />
        <Route path="/today/training" element={<TrainingPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Today training card and the gym checklist', () => {
  it('shows the session on Today, and Start opens the checklist', async () => {
    const user = userEvent.setup()
    await seedBack()
    renderApp()
    expect(await screen.findByText('Back')).toBeInTheDocument()
    expect(screen.getByText('6 exercises')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Start' }))
    expect(await screen.findByRole('heading', { name: 'Back' })).toBeInTheDocument()
    expect(screen.getByText('4 × 8')).toBeInTheDocument()
    expect(screen.getByText('0 of 6 done')).toBeInTheDocument()
  })

  it('ticks exercises, keeps them after a reload, and Finish returns to Today', async () => {
    const user = userEvent.setup()
    await seedBack()
    const { unmount } = renderApp('/today/training')
    await user.click(await screen.findByRole('checkbox', { name: 'Lat pulldown' }))
    await user.click(screen.getByRole('checkbox', { name: 'Barbell row' }))
    expect(screen.getByText('2 of 6 done')).toBeInTheDocument()
    await vi.waitFor(async () =>
      expect((await dayLogsRepo.get('2026-12-29'))?.session?.exercises.filter((e) => e.done)).toHaveLength(2),
    )

    unmount()
    renderApp('/today/training')
    expect(await screen.findByText('2 of 6 done')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Lat pulldown' })).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Finish session' }))
    expect(await screen.findByText('2 of 6 done')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Continue' })).toBeInTheDocument()
  })

  it('offers "Update from session" only when the session changed, and keeps done exercises', async () => {
    const user = userEvent.setup()
    const back = await seedBack()
    renderApp('/today/training')
    await user.click(await screen.findByRole('checkbox', { name: 'Lat pulldown' }))
    expect(screen.queryByRole('button', { name: 'Update from session' })).not.toBeInTheDocument()

    await act(async () => {
      await sessionsRepo.put({ ...back, exercises: [...back.exercises, { id: 'e9', name: 'Shrug', sets: 3, reps: 12 }] })
    })
    // The page checks the source session when it loads.
    await user.click(screen.getByRole('checkbox', { name: 'Barbell row' }))
    await user.click(await screen.findByRole('button', { name: 'Update from session' }))
    expect(await screen.findByRole('checkbox', { name: 'Shrug' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Lat pulldown' })).toBeChecked()
    expect(screen.getByText('2 of 7 done')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update from session' })).not.toBeInTheDocument()
  })

  it('hides "Update from session" when the session was deleted', async () => {
    const back = await seedBack()
    renderApp('/today/training')
    await screen.findByText('0 of 6 done')
    await act(async () => {
      await sessionsRepo.put({ ...back, name: 'Back day' })
      await sessionsRepo.remove(back.id)
    })
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: 'Deadlift' }))
    expect(screen.queryByRole('button', { name: 'Update from session' })).not.toBeInTheDocument()
  })

  it('a rest day offers to change today’s session', async () => {
    const user = userEvent.setup()
    const back = await seedBack()
    await scheduleRepo.setDay(1, null) // Tuesday is rest now
    renderApp()
    expect(await screen.findByText('Rest day')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: "Change today's session" }))
    await user.click(await screen.findByRole('button', { name: /Back/ }))
    expect(await screen.findByText('6 exercises')).toBeInTheDocument()
    expect((await dayLogsRepo.get('2026-12-29'))?.session?.sessionId).toBe(back.id)
  })

  it('a training day with no schedule says so and lets the owner pick', async () => {
    await sessionsRepo.put({ name: 'Legs', exercises: [{ id: 'l1', name: 'Squat', sets: 5, reps: 5 }] })
    renderApp()
    expect(await screen.findByText('No session planned')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pick a session' })).toBeInTheDocument()
  })
})
