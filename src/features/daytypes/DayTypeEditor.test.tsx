import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DayTypeId } from '../../core/types'
import { dayTypesRepo } from '../../db/dayTypes'
import { foodsRepo } from '../../db/foods'
import { mealsRepo } from '../../db/meals'
import { resetDb } from '../../test/db'
import { DayTypeEditor } from './DayTypeEditor'

beforeEach(resetDb)

function renderEditor(id: DayTypeId) {
  return render(
    <MemoryRouter>
      <DayTypeEditor id={id} />
    </MemoryRouter>,
  )
}

describe('DayTypeEditor', () => {
  it('recalculates kcal from the macros while kcal has not been typed by hand', async () => {
    const user = userEvent.setup()
    renderEditor('training')
    const protein = await screen.findByLabelText('Protein')
    await screen.findByDisplayValue('2450')
    await user.clear(protein)
    await user.type(protein, '200')
    // 200*4 + 280*4 + 70*9 + 30*2
    expect(screen.getByLabelText('kcal')).toHaveValue('2610')
    expect(screen.getByText(/Calculated from your macros/)).toBeInTheDocument()
  })

  it('keeps a kcal typed by hand and offers the calculated value', async () => {
    const user = userEvent.setup()
    renderEditor('training')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2450')
    await user.clear(kcal)
    await user.type(kcal, '2500')
    const fat = screen.getByLabelText('Fat')
    await user.clear(fat)
    await user.type(fat, '80')
    expect(kcal).toHaveValue('2500')
    await user.click(screen.getByRole('button', { name: /Use 2,540/ }))
    expect(kcal).toHaveValue('2540')
  })

  it('shows each day type with its own targets', async () => {
    const { unmount } = renderEditor('training')
    expect(await screen.findByDisplayValue('2450')).toBeInTheDocument()
    expect(screen.getByLabelText('Carbs')).toHaveValue('280')
    unmount()
    renderEditor('rest')
    expect(await screen.findByDisplayValue('2150')).toBeInTheDocument()
    expect(screen.getByLabelText('Carbs')).toHaveValue('205')
  })

  it('saves rest targets without touching training', async () => {
    const user = userEvent.setup()
    renderEditor('rest')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2150')
    await user.clear(kcal)
    await user.type(kcal, '2000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    expect((await dayTypesRepo.get('rest')).targets.kcal).toBe(2000)
    expect((await dayTypesRepo.get('training')).targets.kcal).toBe(2450)
  })

  it('adds default meals in order', async () => {
    const user = userEvent.setup()
    const lunch = await mealsRepo.put({ name: 'Chicken rice', items: [] })
    const oats = await mealsRepo.put({ name: 'Oats + whey', items: [] })
    const training = await dayTypesRepo.get('training')
    await dayTypesRepo.put({ ...training, mealIds: [lunch.id] })

    renderEditor('training')
    await screen.findByText('Chicken rice')
    await user.click(screen.getByRole('button', { name: 'Add meal' }))
    const sheet = await screen.findByRole('dialog', { name: 'Add meal' })
    await user.click(await within(sheet).findByRole('button', { name: /Oats \+ whey/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    expect((await dayTypesRepo.get('training')).mealIds).toEqual([lunch.id, oats.id])
  })

  it('disables save for a target that does not parse', async () => {
    const user = userEvent.setup()
    renderEditor('training')
    const fat = await screen.findByLabelText('Fat')
    await screen.findByDisplayValue('2450')
    await user.clear(fat)
    await user.type(fat, '-5')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('DayTypeEditor kcal follows the macros', () => {
  it('opens the defaults with kcal calculated from the macros, and saves it', async () => {
    const user = userEvent.setup()
    renderEditor('training')
    // 160*4 + 280*4 + 70*9 + 30*2 = 2450, the stored default
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2450')
    expect(screen.getByText(/Calculated from your macros/)).toBeInTheDocument()

    const fat = screen.getByLabelText('Fat')
    await user.clear(fat)
    await user.type(fat, '60')
    expect(kcal).toHaveValue('2360')

    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    const saved = await dayTypesRepo.get('training')
    expect(saved.targets.kcal).toBe(2360)
    expect(saved.kcalManual).toBeUndefined()
  })

  it('keeps a kcal set by hand, and "Use" switches back to calculated', async () => {
    const user = userEvent.setup()
    const training = await dayTypesRepo.get('training')
    await dayTypesRepo.put({ ...training, targets: { ...training.targets, kcal: 2400 }, kcalManual: true })
    renderEditor('training')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2400')
    expect(screen.queryByText(/Calculated from your macros/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Use 2,450/ }))
    expect(kcal).toHaveValue('2450')
    expect(screen.getByText(/Calculated from your macros/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    const saved = await dayTypesRepo.get('training')
    expect(saved.targets.kcal).toBe(2450)
    expect(saved.kcalManual).toBeUndefined()
  })

  it('remembers that kcal was typed by hand', async () => {
    const user = userEvent.setup()
    renderEditor('rest')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2150')
    await user.clear(kcal)
    await user.type(kcal, '2000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    expect((await dayTypesRepo.get('rest')).kcalManual).toBe(true)
  })

  it('never shows NaN when a macro is cleared', async () => {
    const user = userEvent.setup()
    renderEditor('training')
    const fat = await screen.findByLabelText('Fat')
    await screen.findByDisplayValue('2450')
    await user.clear(fat)
    expect(screen.getByLabelText('kcal')).not.toHaveValue('NaN')
    expect(document.body.textContent).not.toMatch(/NaN/)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.queryByText(/Calculated from your macros/)).not.toBeInTheDocument()
  })
})

describe('DayTypeEditor clearing kcal', () => {
  it('goes back to the calculated kcal when the cleared field loses focus', async () => {
    const user = userEvent.setup()
    const training = await dayTypesRepo.get('training')
    await dayTypesRepo.put({ ...training, targets: { ...training.targets, kcal: 2400 }, kcalManual: true })
    renderEditor('training')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2400')
    await user.clear(kcal)
    expect(kcal).toHaveValue('')
    await user.tab()
    expect(kcal).toHaveValue('2450')
    expect(screen.getByText(/Calculated from your macros/)).toBeInTheDocument()
  })
})

describe('DayTypeEditor with a typed-totals meal', () => {
  it('shows the typed kcal of the meal', async () => {
    const meal = await mealsRepo.put({ name: 'Burger', items: [], entered: true })
    const food = await foodsRepo.put({
      name: 'Burger',
      per100: { kcal: 725, protein: 40, carbs: 60, fat: 35, fibre: 5 },
      per: 'g',
      units: [{ label: 'portion', grams: 100 }],
      source: 'manual',
      mealId: meal.id,
    })
    await mealsRepo.put({ ...meal, items: [{ foodId: food.id, grams: 100 }] })
    await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [meal.id] })
    renderEditor('training')
    const row = (await screen.findByText('Burger')).closest('li')!
    expect(row).toHaveTextContent('725')
  })
})

describe('DayTypeEditor with a record saved before kcalManual existed', () => {
  const legacy = async (kcal: number, mealIds: string[] = []) => {
    const t = await dayTypesRepo.get('training')
    const { kcalManual: _k, ...rest } = t
    void _k
    await dayTypesRepo.put({ ...rest, targets: { ...t.targets, kcal }, mealIds })
  }

  it('keeps a stored kcal that differs from the macros, even after other edits', async () => {
    const user = userEvent.setup()
    const a = await mealsRepo.put({ name: 'Breakfast', items: [] })
    const b = await mealsRepo.put({ name: 'Lunch', items: [] })
    await legacy(2600, [a.id, b.id])
    renderEditor('training')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2600')
    expect(screen.getByRole('button', { name: /Use 2,450/ })).toBeInTheDocument()
    expect(screen.queryByText(/Calculated from your macros/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Move Lunch up' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    const saved = await dayTypesRepo.get('training')
    expect(saved.targets.kcal).toBe(2600)
    expect(saved.mealIds).toEqual([b.id, a.id])
    expect(kcal).toHaveValue('2600')
  })

  it('follows the macros when the stored kcal already matches them', async () => {
    const user = userEvent.setup()
    await legacy(2450)
    renderEditor('training')
    await screen.findByDisplayValue('2450')
    expect(screen.getByText(/Calculated from your macros/)).toBeInTheDocument()
    const fat = screen.getByLabelText('Fat')
    await user.clear(fat)
    await user.type(fat, '60')
    expect(screen.getByLabelText('kcal')).toHaveValue('2360')
  })
})
