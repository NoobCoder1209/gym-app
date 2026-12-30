import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { foodsRepo } from '../../db/foods'
import { resetDb } from '../../test/db'
import { PlanPage } from './PlanPage'

beforeEach(resetDb)

describe('PlanPage', () => {
  it('lists days, library counts and the later sections', async () => {
    await foodsRepo.put({ name: 'Rice', per100: { kcal: 130, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'manual' })
    render(
      <MemoryRouter>
        <PlanPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('2,450 kcal, 0 meals')).toBeInTheDocument()
    expect(screen.getByText('2,150 kcal, 0 meals')).toBeInTheDocument()
    expect(screen.getByText('1 saved')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Foods/ })).toHaveAttribute('href', '/plan/foods')
  })

  it('counts live training sessions', async () => {
    const { sessionsRepo } = await import('../../db/sessions')
    await sessionsRepo.put({ name: 'Back', exercises: [] })
    const gone = await sessionsRepo.put({ name: 'Old', exercises: [] })
    await sessionsRepo.remove(gone.id)
    render(
      <MemoryRouter>
        <PlanPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('1 session')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Training sessions/ })).toHaveAttribute('href', '/plan/sessions')
  })

  it('summarises the week', async () => {
    const { sessionsRepo } = await import('../../db/sessions')
    const { scheduleRepo } = await import('../../db/schedule')
    const { unmount } = render(
      <MemoryRouter>
        <PlanPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Not set yet')).toBeInTheDocument()
    unmount()
    const back = await sessionsRepo.put({ name: 'Back', exercises: [] })
    const gone = await sessionsRepo.put({ name: 'Old', exercises: [] })
    for (const i of [0, 1, 2, 3, 4]) await scheduleRepo.setDay(i, back.id)
    await scheduleRepo.setDay(5, gone.id)
    await sessionsRepo.remove(gone.id)
    render(
      <MemoryRouter>
        <PlanPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('5 training, 2 rest')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Weekly schedule/ })).toHaveAttribute('href', '/plan/schedule')
  })
})

