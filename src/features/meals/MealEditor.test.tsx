import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mealsRepo } from '../../db/meals'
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
