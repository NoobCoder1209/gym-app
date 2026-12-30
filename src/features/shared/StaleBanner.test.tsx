import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { dayTypesRepo } from '../../db/dayTypes'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { applyRemote } from '../../sync/records'
import { resetDb } from '../../test/db'
import { DayTypeEditor } from '../daytypes/DayTypeEditor'
import { FoodForm } from '../foods/FoodForm'
import { MealEditor } from '../meals/MealEditor'

beforeEach(resetDb)

const BANNER = 'Updated on another device. Reload?'

describe('editors and records changed by a sync', () => {
  it('FoodForm warns, blocks saving, and reloads the newer copy', async () => {
    const user = userEvent.setup()
    const food = await foodsRepo.put({ name: 'Rice', per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 }, per: 'g', units: [], source: 'manual' })
    render(<FoodForm initial={food} onSaved={() => {}} />)
    await user.type(screen.getByLabelText('Name'), ' bowl')
    await act(async () => {
      await applyRemote([{ kind: 'food', id: food.id, data: { ...food, name: 'Basmati rice' }, updatedAt: food.updatedAt + 10 }])
    })
    expect(await screen.findByText(BANNER)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save food' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(await screen.findByDisplayValue('Basmati rice')).toBeInTheDocument()
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save food' })).toBeEnabled()
  })

  it('MealEditor warns and reloads the newer copy', async () => {
    const user = userEvent.setup()
    const meal = await mealsRepo.put({ name: 'Bowl', items: [] })
    render(
      <MemoryRouter>
        <MealEditor meal={meal} />
      </MemoryRouter>,
    )
    await act(async () => {
      await applyRemote([{ kind: 'meal', id: meal.id, data: { ...meal, name: 'Big bowl' }, updatedAt: meal.updatedAt + 10 }])
    })
    expect(await screen.findByText(BANNER)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save meal' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(await screen.findByDisplayValue('Big bowl')).toBeInTheDocument()
  })

  it('DayTypeEditor warns and reloads the newer copy', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <DayTypeEditor id="rest" />
      </MemoryRouter>,
    )
    await screen.findByDisplayValue('2150')
    const rest = await dayTypesRepo.get('rest')
    await act(async () => {
      await applyRemote([{ kind: 'dayType', id: 'rest', data: { ...rest, targets: { ...rest.targets, kcal: 1900 }, kcalManual: true }, updatedAt: 99 }])
    })
    expect(await screen.findByText(BANNER)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(await screen.findByDisplayValue('1900')).toBeInTheDocument()
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  })

  it('ignores changes to other records', async () => {
    const food = await foodsRepo.put({ name: 'Rice', per100: { kcal: 130, protein: 0, carbs: 0, fat: 0, fibre: 0 }, per: 'g', units: [], source: 'manual' })
    render(<FoodForm initial={food} onSaved={() => {}} />)
    await act(async () => {
      await applyRemote([{ kind: 'food', id: 'other', data: { ...food, id: 'other' }, updatedAt: 5 }])
    })
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  })
})
