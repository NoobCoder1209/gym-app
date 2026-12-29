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
    expect(screen.queryByRole('link', { name: /Weekly schedule/ })).not.toBeInTheDocument()
    expect(screen.getByText('Weekly schedule').closest('[aria-disabled]')).toBeInTheDocument()
  })
})
