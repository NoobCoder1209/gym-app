import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Food } from '../../core/types'
import { foodsRepo } from '../../db/foods'
import { resetDb } from '../../test/db'
import { FoodForm } from './FoodForm'

beforeEach(resetDb)

async function fillRice(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Name'), 'Rice')
  await user.type(screen.getByLabelText('kcal'), '130')
  await user.type(screen.getByLabelText('Protein'), '2,7')
  await user.type(screen.getByLabelText('Carbs'), '28')
  await user.type(screen.getByLabelText('Fat'), '0,3')
  await user.type(screen.getByLabelText('Fibre'), '0,4')
}

describe('FoodForm', () => {
  it('fills kcal from the macros when kcal is left to the app', async () => {
    const user = userEvent.setup()
    render(<FoodForm onSaved={vi.fn()} />)
    await user.type(screen.getByLabelText('Protein'), '10')
    await user.type(screen.getByLabelText('Carbs'), '20')
    await user.type(screen.getByLabelText('Fat'), '5')
    await user.type(screen.getByLabelText('Fibre'), '2')
    // 10*4 + 20*4 + 5*9 + 2*2
    expect(screen.getByLabelText('kcal')).toHaveValue('169')
  })

  it('keeps the label kcal of a scanned food', async () => {
    const user = userEvent.setup()
    render(<FoodForm initial={{ name: 'Oats', per100: { kcal: 389, protein: 13, carbs: 60, fat: 7, fibre: 10 } }} onSaved={vi.fn()} />)
    const fat = screen.getByLabelText('Fat')
    await user.clear(fat)
    await user.type(fat, '8')
    expect(screen.getByLabelText('kcal')).toHaveValue('389')
  })

  it('saves decimal-comma values and calls onSaved', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn<(f: Food) => void>()
    render(<FoodForm onSaved={onSaved} />)

    await fillRice(user)
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())

    expect(onSaved).toHaveBeenCalledTimes(1)
    const food = onSaved.mock.calls[0][0]
    expect(food.name).toBe('Rice')
    expect(food.per100).toEqual({ kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 })
    expect(food.source).toBe('manual')
    expect(await foodsRepo.get(food.id)).toEqual(food)
  })

  it('keeps save disabled while kcal is empty', async () => {
    const user = userEvent.setup()
    render(<FoodForm onSaved={() => {}} />)
    await user.type(screen.getByLabelText('Name'), 'Rice')
    expect(screen.getByRole('button', { name: 'Save food' })).toBeDisabled()
    await user.type(screen.getByLabelText('kcal'), '130')
    expect(screen.getByRole('button', { name: 'Save food' })).toBeEnabled()
  })

  it('accepts 0 as a nutrient value but rejects negative or garbage input', async () => {
    const user = userEvent.setup()
    render(<FoodForm onSaved={() => {}} />)
    await user.type(screen.getByLabelText('Name'), 'Coke Zero')
    await user.type(screen.getByLabelText('kcal'), '0')
    expect(screen.getByRole('button', { name: 'Save food' })).toBeEnabled()
    await user.type(screen.getByLabelText('Fat'), '-1')
    expect(screen.getByRole('button', { name: 'Save food' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Fat'))
    await user.type(screen.getByLabelText('Fat'), 'abc')
    expect(screen.getByRole('button', { name: 'Save food' })).toBeDisabled()
  })

  it('saves a unit row', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn<(f: Food) => void>()
    render(<FoodForm onSaved={onSaved} />)
    await fillRice(user)
    await user.click(screen.getByRole('button', { name: 'Add unit' }))
    await user.type(screen.getByLabelText('Unit name'), 'piece')
    await user.type(screen.getByLabelText('Unit grams'), '50')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onSaved.mock.calls[0][0].units).toEqual([{ label: 'piece', grams: 50 }])
  })

  it('asks to check values for an incomplete draft, and clears the flag on save', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn<(f: Food) => void>()
    render(
      <FoodForm
        initial={{
          name: 'Biscuits',
          nameOriginal: 'Бисквити',
          barcode: '3800987654321',
          per100: { kcal: 239, protein: 6, carbs: 70, fat: 12, fibre: 0 },
          per: 'g',
          units: [],
          source: 'off',
          incomplete: true,
        }}
        onSaved={onSaved}
      />,
    )
    expect(screen.getByText(/Check these values/)).toBeInTheDocument()
    expect(screen.getByLabelText('kcal')).toHaveValue('239')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    const food = onSaved.mock.calls[0][0]
    expect(food.incomplete).toBeUndefined()
    expect(food.source).toBe('off')
    expect(food.barcode).toBe('3800987654321')
    expect(food.nameOriginal).toBe('Бисквити')
  })

  it('updates an existing food in place', async () => {
    const user = userEvent.setup()
    const existing = await foodsRepo.put({
      name: 'Rice',
      per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 },
      per: 'g',
      units: [],
      source: 'manual',
    })
    const onSaved = vi.fn<(f: Food) => void>()
    render(<FoodForm initial={existing} onSaved={onSaved} />)
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'White rice')
    await user.click(screen.getByRole('button', { name: 'Save food' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onSaved.mock.calls[0][0].id).toBe(existing.id)
    expect((await foodsRepo.all()).map((f) => f.name)).toEqual(['White rice'])
  })
})

describe('FoodForm kcal from macros', () => {
  it('fills kcal once when a scanned product has macros but no energy value', () => {
    render(
      <FoodForm
        initial={{ name: 'Bread', per100: { kcal: 0, protein: 9, carbs: 49, fat: 3, fibre: 3 }, per: 'g', units: [], source: 'off', incomplete: true }}
        onSaved={() => {}}
      />,
    )
    // 9*4 + 49*4 + 3*9 + 3*2
    expect(screen.getByLabelText('kcal')).toHaveValue('265')
  })

  it('goes back to calculated kcal after kcal is cleared', async () => {
    const user = userEvent.setup()
    render(<FoodForm initial={{ name: 'Oats', per100: { kcal: 389, protein: 13, carbs: 60, fat: 7, fibre: 10 } }} onSaved={() => {}} />)
    const kcal = screen.getByLabelText('kcal')
    await user.clear(kcal)
    await user.tab()
    // 13*4 + 60*4 + 7*9 + 10*2
    expect(kcal).toHaveValue('375')
    const fat = screen.getByLabelText('Fat')
    await user.clear(fat)
    await user.type(fat, '8')
    expect(kcal).toHaveValue('384')
  })
})
