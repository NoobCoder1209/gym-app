import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDayLog } from '../../core/day'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { FoodEditPage } from '../foods/FoodList'
import { MealEditPage, MealListPage } from './MealList'
import { dayTypesRepo } from '../../db/dayTypes'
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

describe('MealEditor with totals typed in', () => {
  it('saves a meal from typed totals, with kcal filled from the macros', async () => {
    const user = userEvent.setup()
    const onSaved = renderEditor()
    await user.type(screen.getByLabelText('Name'), 'Restaurant burger')
    await user.click(screen.getByRole('button', { name: 'Enter totals' }))
    await user.type(screen.getByLabelText('Protein'), '40')
    await user.type(screen.getByLabelText('Carbs'), '60')
    await user.type(screen.getByLabelText('Fat'), '35')
    await user.type(screen.getByLabelText('Fibre'), '5')
    // 40*4 + 60*4 + 35*9 + 5*2
    expect(screen.getByLabelText('kcal')).toHaveValue('725')
    await user.click(screen.getByRole('button', { name: 'Save meal' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const meal = onSaved.mock.calls[0][0]
    expect(meal.entered).toBe(true)
    expect(meal.items).toHaveLength(1)
    const food = await foodsRepo.get(meal.items[0].foodId)
    expect(food?.name).toBe('Restaurant burger')
    expect(food?.per100).toEqual({ kcal: 725, protein: 40, carbs: 60, fat: 35, fibre: 5 })
    expect(food?.units).toEqual([{ label: 'portion', grams: 100 }])
    expect(meal.items[0].grams).toBe(100)
  })

  it('opens a typed-totals meal with its values and updates the same food on save', async () => {
    const user = userEvent.setup()
    const meal = await mealsRepo.put({ name: 'Pizza', items: [], entered: true })
    const food = await seedFood('Pizza', nutrients(900, 35, 100, 38, 6), {
      units: [{ label: 'portion', grams: 100 }],
      mealId: meal.id,
      nameOriginal: 'Пица',
    })
    await mealsRepo.put({ ...meal, items: [{ foodId: food.id, grams: 100 }] })
    const onSaved = vi.fn()
    render(
      <MemoryRouter>
        <MealEditor meal={{ ...meal, items: [{ foodId: food.id, grams: 100 }] }} enteredFood={food} onSaved={onSaved} />
      </MemoryRouter>,
    )
    await screen.findByDisplayValue('900')
    expect(screen.getByLabelText('kcal')).toHaveValue('900')
    const fat = screen.getByLabelText('Fat')
    await user.clear(fat)
    await user.type(fat, '30')
    await user.click(screen.getByRole('button', { name: 'Save meal' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const saved = onSaved.mock.calls[0][0]
    expect(saved.items[0].foodId).toBe(food.id)
    // kcal stays as stored (it was set, not calculated)
    const stored = await foodsRepo.get(food.id)
    expect(stored?.per100).toEqual({ kcal: 900, protein: 35, carbs: 100, fat: 30, fibre: 6 })
    // fields the editor does not show are kept
    expect(stored?.nameOriginal).toBe('Пица')
    expect(stored?.mealId).toBe(meal.id)
  })
})

describe('typed-totals meals stay out of the food library', () => {
  async function saveBurger(user: ReturnType<typeof userEvent.setup>) {
    const onSaved = renderEditor()
    await user.type(screen.getByLabelText('Name'), 'Burger')
    await user.click(screen.getByRole('button', { name: 'Enter totals' }))
    await user.type(screen.getByLabelText('Protein'), '40')
    await user.type(screen.getByLabelText('Carbs'), '60')
    await user.type(screen.getByLabelText('Fat'), '35')
    await user.type(screen.getByLabelText('Fibre'), '5')
    await user.click(screen.getByRole('button', { name: 'Save meal' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    return onSaved.mock.calls[0][0] as import('../../core/types').Meal
  }

  it('hides the meal food from search but still loads it', async () => {
    const user = userEvent.setup()
    const meal = await saveBurger(user)
    const food = await foodsRepo.get(meal.items[0].foodId)
    expect(food?.mealId).toBe(meal.id)
    expect(await foodsRepo.search('burg')).toEqual([])
    expect(await foodsRepo.all()).toEqual([])
  })

  it('deletes the meal food with the meal', async () => {
    const user = userEvent.setup()
    const meal = await saveBurger(user)
    await mealsRepo.remove(meal.id)
    expect((await foodsRepo.get(meal.items[0].foodId))?.deletedAt).toEqual(expect.any(Number))
  })

  it('shows the typed kcal in the meals list', async () => {
    const user = userEvent.setup()
    await saveBurger(user)
    cleanup()
    render(
      <MemoryRouter>
        <MealListPage />
      </MemoryRouter>,
    )
    const row = await screen.findByRole('link', { name: /Burger/ })
    expect(row).toHaveTextContent('725')
  })

  it('plans into Today as one 100 g item', async () => {
    const user = userEvent.setup()
    const meal = await saveBurger(user)
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [meal.id] })
    const food = (await foodsRepo.get(meal.items[0].foodId))!
    const log = buildDayLog('2026-12-30', await dayTypesRepo.get('training'), await mealsRepo.all(), new Map([[food.id, food]]))
    expect(log.entries[0].items.map((i) => [i.foodName, i.grams, i.per100.kcal])).toEqual([['Burger', 100, 725]])
  })
})

describe('MealEditPage for a typed-totals meal', () => {
  it('starts empty and saves a new food when the meal food is missing', async () => {
    const user = userEvent.setup()
    const meal = await mealsRepo.put({ name: 'Kebab', items: [{ foodId: 'gone', grams: 100 }], entered: true })
    render(
      <MemoryRouter initialEntries={[`/plan/meals/${meal.id}`]}>
        <Routes>
          <Route path="/plan/meals/:id" element={<MealEditPage />} />
          <Route path="/plan/meals" element={<p>Meals list</p>} />
        </Routes>
      </MemoryRouter>,
    )
    const kcal = await screen.findByLabelText('kcal')
    expect(kcal).toHaveValue('')
    await user.type(kcal, '650')
    await user.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(await screen.findByText('Meals list')).toBeInTheDocument()
    const saved = (await mealsRepo.get(meal.id))!
    expect(saved.items[0].foodId).not.toBe('gone')
    const food = await foodsRepo.get(saved.items[0].foodId)
    expect(food?.per100.kcal).toBe(650)
    expect(food?.mealId).toBe(meal.id)
  })
})

describe('MealEditor switching modes', () => {
  beforeEach(async () => {
    await seedFood('Rice', nutrients(130, 2.7, 28, 0.3, 0.4))
    await seedFood('Chicken', nutrients(165, 31, 0, 3.6, 0))
  })

  it('seeds typed totals from the foods and warns they will be replaced', async () => {
    const user = userEvent.setup()
    renderEditor()
    await addFood(user, 'Rice', '200')
    await addFood(user, 'Chicken', '150')
    await user.click(screen.getByRole('button', { name: 'Enter totals' }))
    expect(screen.getByLabelText('kcal')).toHaveValue('508')
    // 2.7*2 + 31*1.5 = 51.9 protein; 0.3*2 + 3.6*1.5 = 6 fat
    expect(screen.getByLabelText('Protein')).toHaveValue('51.9')
    expect(screen.getByLabelText('Fat')).toHaveValue('6')
    expect(screen.getByText('Saving replaces the foods in this meal.')).toBeInTheDocument()
  })

  it('turns a typed-totals meal into a food-built one and drops the hidden food', async () => {
    const user = userEvent.setup()
    const meal = await mealsRepo.put({ name: 'Pizza', items: [], entered: true })
    const food = await seedFood('Pizza', nutrients(900), { units: [{ label: 'portion', grams: 100 }], mealId: meal.id })
    const full = await mealsRepo.put({ ...meal, items: [{ foodId: food.id, grams: 100 }] })
    const onSaved = vi.fn()
    render(
      <MemoryRouter>
        <MealEditor meal={full} enteredFood={food} onSaved={onSaved} />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'Build from foods' }))
    expect(screen.queryByLabelText('Pizza amount')).not.toBeInTheDocument()
    await addFood(user, 'Rice', '200')
    await user.click(screen.getByRole('button', { name: 'Save meal' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const saved = onSaved.mock.calls[0][0]
    expect(saved.entered).toBeUndefined()
    expect(saved.items.map((i: { grams: number }) => i.grams)).toEqual([200])
    expect((await foodsRepo.get(food.id))?.deletedAt).toEqual(expect.any(Number))
  })

  it('goes back to calculated kcal after the typed kcal is cleared', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.click(screen.getByRole('button', { name: 'Enter totals' }))
    const kcal = screen.getByLabelText('kcal')
    await user.type(kcal, '800')
    await user.type(screen.getByLabelText('Protein'), '50')
    expect(kcal).toHaveValue('800')
    await user.clear(kcal)
    await user.tab()
    expect(kcal).toHaveValue('200')
  })
})

describe('MealEditor from typed totals to foods', () => {
  it('warns, keeps Save disabled until a food is added, and deletes nothing', async () => {
    const user = userEvent.setup()
    const meal = await mealsRepo.put({ name: 'Pizza', items: [], entered: true })
    const food = await seedFood('Pizza', nutrients(900), { units: [{ label: 'portion', grams: 100 }], mealId: meal.id })
    const full = await mealsRepo.put({ ...meal, items: [{ foodId: food.id, grams: 100 }] })
    render(
      <MemoryRouter>
        <MealEditor meal={full} enteredFood={food} />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'Build from foods' }))
    expect(screen.getByText('Saving replaces the totals you entered.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save meal' })).toBeDisabled()
    expect((await foodsRepo.get(food.id))?.deletedAt).toBeUndefined()
    expect((await mealsRepo.get(meal.id))?.entered).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Enter totals' }))
    expect(screen.queryByText('Saving replaces the totals you entered.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save meal' })).toBeEnabled()
  })
})
