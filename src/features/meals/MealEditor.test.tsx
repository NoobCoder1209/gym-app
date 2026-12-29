import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { FoodEditPage } from '../foods/FoodList'
import { MealEditPage } from './MealList'
import { resetDb } from '../../test/db'
import { nutrients, seedFood } from '../../test/seed'
import { MealEditor } from './MealEditor'

beforeEach(resetDb)

type User = ReturnType<typeof userEvent.setup>

async function addFood(user: User, name: string, grams: string) {
  await user.click(screen.getByRole('button', { name: 'Add food' }))
  const picker = await screen.findByRole('dialog', { name: 'Add food' })
  await user.click(await within(picker).findByRole('button', { name: new RegExp(name) }))
  const input = await screen.findByLabelText(`${name} amount`)
  await user.clear(input)
  await user.type(input, grams)
}

function renderEditor(onSaved = vi.fn()) {
  render(
    <MemoryRouter>
      <MealEditor onSaved={onSaved} />
    </MemoryRouter>,
  )
  return onSaved
}

describe('MealEditor', () => {
  beforeEach(async () => {
    await seedFood('Rice', nutrients(130, 2.7, 28, 0.3, 0.4))
    await seedFood('Chicken', nutrients(165, 31, 0, 3.6, 0))
  })

  it('shows live totals while editing, without saving', async () => {
    const user = userEvent.setup()
    renderEditor()
    await addFood(user, 'Rice', '200')
    await addFood(user, 'Chicken', '150')
    expect(screen.getByTestId('meal-total')).toHaveTextContent('508 kcal')

    const rice = screen.getByLabelText('Rice amount')
    await user.clear(rice)
    await user.type(rice, '250')
    expect(screen.getByTestId('meal-total')).toHaveTextContent('573 kcal')
    expect(await mealsRepo.all()).toEqual([])
  })

  it('scales every item', async () => {
    const user = userEvent.setup()
    renderEditor()
    await addFood(user, 'Rice', '250')
    await addFood(user, 'Chicken', '150')
    await user.click(screen.getByRole('button', { name: 'Scale ×1.5' }))
    expect(screen.getByLabelText('Rice amount')).toHaveValue('375')
    expect(screen.getByLabelText('Chicken amount')).toHaveValue('225')
  })

  it('saves the meal', async () => {
    const user = userEvent.setup()
    const onSaved = renderEditor()
    await user.type(screen.getByLabelText('Name'), 'Chicken rice')
    await addFood(user, 'Rice', '200')
    await addFood(user, 'Chicken', '12,5')
    await user.click(screen.getByRole('button', { name: 'Save meal' }))

    const [meal] = await mealsRepo.all()
    expect(meal.name).toBe('Chicken rice')
    expect(meal.items.map((i) => i.grams)).toEqual([200, 12.5])
    expect(onSaved).toHaveBeenCalledWith(meal)
  })

  it('disables save for an invalid amount', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.type(screen.getByLabelText('Name'), 'Rice bowl')
    await addFood(user, 'Rice', '0')
    expect(screen.getByRole('button', { name: 'Save meal' })).toBeDisabled()
    expect(screen.getByTestId('meal-total')).toHaveTextContent('0 kcal')
  })
})

describe('MealEditor with a deleted food', () => {
  it('marks the deleted food and leaves it out of the total', async () => {
    const rice = await seedFood('Rice', nutrients(130))
    const oil = await seedFood('Olive oil', nutrients(884))
    await foodsRepo.remove(oil.id)
    const meal = await mealsRepo.put({
      name: 'Rice bowl',
      items: [
        { foodId: rice.id, grams: 100 },
        { foodId: oil.id, grams: 10 },
      ],
    })
    render(
      <MemoryRouter>
        <MealEditor meal={meal} />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Olive oil (deleted)')).toBeInTheDocument()
    expect(screen.getByTestId('meal-total')).toHaveTextContent('130 kcal')
  })
})

describe('meal and food deletion', () => {
  it('asks before deleting a meal', async () => {
    const user = userEvent.setup()
    const meal = await mealsRepo.put({ name: 'Rice bowl', items: [] })
    render(
      <MemoryRouter initialEntries={[`/plan/meals/${meal.id}`]}>
        <Routes>
          <Route path="/plan/meals/:id" element={<MealEditPage />} />
          <Route path="/plan/meals" element={<p>Meals list</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: 'Delete meal' }))
    expect(await mealsRepo.all()).toHaveLength(1)
    await user.click(within(screen.getByRole('dialog', { name: 'Delete Rice bowl?' })).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Meals list')).toBeInTheDocument()
    expect(await mealsRepo.all()).toHaveLength(0)
  })

  it('asks before deleting a food', async () => {
    const user = userEvent.setup()
    const rice = await seedFood('Rice', nutrients(130))
    render(
      <MemoryRouter initialEntries={[`/plan/foods/${rice.id}`]}>
        <Routes>
          <Route path="/plan/foods/:id" element={<FoodEditPage />} />
          <Route path="/plan/foods" element={<p>Foods list</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: 'Delete food' }))
    expect(await foodsRepo.all()).toHaveLength(1)
    await user.click(within(screen.getByRole('dialog', { name: 'Delete Rice?' })).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Foods list')).toBeInTheDocument()
    expect(await foodsRepo.all()).toHaveLength(0)
  })
})
