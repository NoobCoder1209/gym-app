import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DayTypeId } from '../../core/types'
import { dayTypesRepo } from '../../db/dayTypes'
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
    await screen.findByDisplayValue('2400')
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
    await screen.findByDisplayValue('2400')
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
    expect(await screen.findByDisplayValue('2400')).toBeInTheDocument()
    expect(screen.getByLabelText('Carbs')).toHaveValue('280')
    unmount()
    renderEditor('rest')
    expect(await screen.findByDisplayValue('2100')).toBeInTheDocument()
    expect(screen.getByLabelText('Carbs')).toHaveValue('205')
  })

  it('saves rest targets without touching training', async () => {
    const user = userEvent.setup()
    renderEditor('rest')
    const kcal = await screen.findByLabelText('kcal')
    await screen.findByDisplayValue('2100')
    await user.clear(kcal)
    await user.type(kcal, '2000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved')
    expect((await dayTypesRepo.get('rest')).targets.kcal).toBe(2000)
    expect((await dayTypesRepo.get('training')).targets.kcal).toBe(2400)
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
    await screen.findByDisplayValue('2400')
    await user.clear(fat)
    await user.type(fat, '-5')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
