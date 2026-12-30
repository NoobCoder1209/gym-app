import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate } from '../../core/date'
import type { Food } from '../../core/types'
import { db } from '../../db/db'
import { dayLogsRepo } from '../../db/dayLogs'
import { dayTypesRepo } from '../../db/dayTypes'
import { mealsRepo } from '../../db/meals'
import { resetDb } from '../../test/db'
import { nutrients, seedFood } from '../../test/seed'
import { PortionSheet } from './PortionSheet'
import { TodayPage } from './TodayPage'

beforeEach(resetDb)
afterEach(() => {
  vi.useRealTimers()
})

/** Seeds training-day meals with the given kcal (one 100 g item each), in order. */
async function seedTrainingMeals(meals: [string, number][]) {
  const ids: string[] = []
  for (const [name, kcal] of meals) {
    const food = await seedFood(`${name} food`, nutrients(kcal, 10, 20, 5, 2))
    ids.push((await mealsRepo.put({ name, items: [{ foodId: food.id, grams: 100 }] })).id)
  }
  // The numbers in these tests are worked out against a 2,400 kcal target, set by hand.
  const training = await dayTypesRepo.get('training')
  await dayTypesRepo.put({ ...training, targets: { ...training.targets, kcal: 2400 }, kcalManual: true, mealIds: ids })
}

function renderToday() {
  return render(
    <MemoryRouter>
      <TodayPage />
    </MemoryRouter>,
  )
}

describe('TodayPage', () => {
  it('shows kcal left, eaten of target and the planned total after ticking meals', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([
      ['Oats and whey', 520],
      ['Chicken and rice', 900],
      ['Salmon and potatoes', 830],
    ])
    renderToday()
    await user.click(await screen.findByRole('checkbox', { name: 'Oats and whey' }))
    await user.click(screen.getByRole('checkbox', { name: 'Chicken and rice' }))

    expect(screen.getByTestId('hero')).toHaveTextContent('980 kcal left')
    expect(screen.getByText('1,420 eaten of 2,400. Everything planned lands at 2,250.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Oats and whey' })).toBeChecked()

    const saved = await dayLogsRepo.get(localDate())
    expect(saved?.entries.filter((e) => e.ticked)).toHaveLength(2)
  })

  it('shows kcal over in a warning style, never a negative number', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([
      ['Breakfast', 520],
      ['Lunch', 900],
      ['Dinner', 1100],
    ])
    renderToday()
    for (const name of ['Breakfast', 'Lunch', 'Dinner']) await user.click(await screen.findByRole('checkbox', { name }))

    expect(screen.getByTestId('hero')).toHaveTextContent('120 kcal over')
    expect(screen.getByText('120')).toHaveClass('text-warn')
    expect(document.body.textContent).not.toMatch(/[-−]\s?\d/)
  })

  it('switches to the new day when the app comes back after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 22, 0))
    const user = userEvent.setup()
    await seedTrainingMeals([['Breakfast', 520]])
    renderToday()
    expect(await screen.findByText(/Wednesday 30 December/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Breakfast' }))
    expect(screen.getByTestId('hero')).toHaveTextContent('1,880 kcal left')

    vi.setSystemTime(new Date(2026, 11, 31, 0, 5))
    act(() => {
      fireEvent(document, new Event('visibilitychange'))
    })

    expect(await screen.findByText(/Thursday 31 December/)).toBeInTheDocument()
    expect(screen.getByTestId('hero')).toHaveTextContent('2,400 kcal left')
    expect(screen.getByRole('checkbox', { name: 'Breakfast' })).not.toBeChecked()
    expect((await dayLogsRepo.get('2026-12-30'))?.entries[0].ticked).toBe(true)
    expect((await dayLogsRepo.get('2026-12-31'))?.entries[0].ticked).toBe(false)
  })

  it('swaps a planned meal for another one, only for today', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([['Breakfast', 520]])
    const pancakes = await seedFood('Pancake mix', nutrients(300))
    await mealsRepo.put({ name: 'Pancakes', items: [{ foodId: pancakes.id, grams: 200 }] })
    renderToday()
    await user.click(await screen.findByRole('checkbox', { name: 'Breakfast' }))
    expect(screen.getByTestId('hero')).toHaveTextContent('1,880 kcal left')

    await user.click(screen.getByRole('button', { name: 'Options for Breakfast' }))
    await user.click(screen.getByRole('button', { name: 'Swap for another meal' }))
    const sheet = await screen.findByRole('dialog', { name: 'Swap for another meal' })
    await user.click(await within(sheet).findByRole('button', { name: /Pancakes/ }))

    const swapped = await screen.findByRole('checkbox', { name: 'Pancakes' })
    expect(swapped).not.toBeChecked()
    expect(screen.getByTestId('hero')).toHaveTextContent('2,400 kcal left')
    expect(screen.getByText('0 eaten of 2,400. Everything planned lands at 600.')).toBeInTheDocument()
    expect((await dayTypesRepo.get('training')).mealIds).toHaveLength(1)
  })

  it('changes an item amount and updates the totals', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([['Breakfast', 520]])
    renderToday()
    await user.click(await screen.findByRole('checkbox', { name: 'Breakfast' }))
    await user.click(screen.getByRole('button', { name: 'Options for Breakfast' }))
    await user.click(screen.getByRole('button', { name: 'Change amounts' }))
    const input = await screen.findByLabelText('Breakfast food amount')
    await user.clear(input)
    await user.type(input, '50')
    await user.click(screen.getByRole('button', { name: 'Save amounts' }))

    expect(await screen.findByText('260 eaten of 2,400. Everything planned lands at 260.')).toBeInTheDocument()
    expect(screen.getByTestId('hero')).toHaveTextContent('2,140 kcal left')
  })

  it('switches to a rest day and offers rest-day meals', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([['Breakfast', 520]])
    const soup = await seedFood('Soup', nutrients(200))
    const soupMeal = await mealsRepo.put({ name: 'Soup', items: [{ foodId: soup.id, grams: 100 }] })
    const rest = await dayTypesRepo.get('rest')
    await dayTypesRepo.put({ ...rest, mealIds: [soupMeal.id] })
    renderToday()
    await user.click(await screen.findByRole('button', { name: 'Training day, change' }))
    expect(screen.getByText(/Also switch to rest-day meals\?/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, use rest-day meals' }))

    expect(await screen.findByRole('checkbox', { name: 'Soup' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Breakfast' })).not.toBeInTheDocument()
    // The day type and the log land in two state updates; wait for both.
    await waitFor(() => expect(screen.getByTestId('hero')).toHaveTextContent('2,150 kcal left'))
  })
})

describe('PortionSheet', () => {
  const food = (extra: Partial<Food> = {}): Food => ({
    id: 'f1',
    name: 'Peanut butter',
    per100: nutrients(400, 25, 20, 50, 6),
    per: 'g',
    units: [],
    source: 'manual',
    updatedAt: 0,
    ...extra,
  })

  it('shows what is left after the portion and the most that fits', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<PortionSheet food={food()} kcalLeftNow={980} onConfirm={onConfirm} onClose={() => {}} />)
    const amount = screen.getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '100')

    expect(within(screen.getByTestId('left-after')).getByText('580 kcal')).toBeInTheDocument()
    expect(screen.getByText('Up to 245 g fits today')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add 100 g to today' }))
    expect(onConfirm).toHaveBeenCalledWith(100)
  })

  it('shows kcal over instead of a negative number', async () => {
    const user = userEvent.setup()
    render(<PortionSheet food={food()} kcalLeftNow={980} onConfirm={() => {}} onClose={() => {}} />)
    const amount = screen.getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '300')
    expect(within(screen.getByTestId('left-after')).getByText('220 kcal over')).toBeInTheDocument()
  })

  it('rejects amounts below 5 g and decimal-comma input is accepted', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<PortionSheet food={food()} kcalLeftNow={980} onConfirm={onConfirm} onClose={() => {}} />)
    const amount = screen.getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '0')
    expect(screen.getByRole('button', { name: /Enter at least 5 g/ })).toBeDisabled()
    await user.clear(amount)
    await user.type(amount, '12,5')
    await user.click(screen.getByRole('button', { name: 'Add 12.5 g to today' }))
    expect(onConfirm).toHaveBeenCalledWith(12.5)
  })

  it('defaults to the serving unit and converts the quantity to grams', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <PortionSheet
        food={food({ units: [{ label: 'serving', grams: 40 }] })}
        kcalLeftNow={980}
        lastGrams={60}
        onConfirm={onConfirm}
        onClose={() => {}}
      />,
    )
    expect(screen.getByLabelText('Amount')).toHaveValue('1')
    expect(screen.getByRole('button', { name: 'serving 40 g' })).toHaveAttribute('aria-pressed', 'true')
    const amount = screen.getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '2')
    expect(within(screen.getByTestId('left-after')).getByText('660 kcal')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Last time 60 g' }))
    await user.click(screen.getByRole('button', { name: 'Add 60 g to today' }))
    expect(onConfirm).toHaveBeenCalledWith(60)
  })

  it('shows No limit for a zero-kcal food', () => {
    render(<PortionSheet food={food({ per100: nutrients(0) })} kcalLeftNow={980} onConfirm={() => {}} onClose={() => {}} />)
    expect(screen.getByText('No limit')).toBeInTheDocument()
  })
})

describe('TodayPage under StrictMode', () => {
  it('creates exactly one log with one entry per default meal', async () => {
    await seedTrainingMeals([
      ['Breakfast', 520],
      ['Lunch', 900],
    ])
    render(
      <StrictMode>
        <MemoryRouter>
          <TodayPage />
        </MemoryRouter>
      </StrictMode>,
    )
    await screen.findByRole('checkbox', { name: 'Lunch' })
    const logs = await db.dayLogs.toArray()
    expect(logs).toHaveLength(1)
    expect(logs[0].entries.map((e) => e.name)).toEqual(['Breakfast', 'Lunch'])
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })
})

describe('TodayPage entry menu', () => {
  it('hides swap for extras and confirms before removing', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([['Breakfast', 520]])
    const banana = await seedFood('Banana', nutrients(89))
    renderToday()
    await screen.findByRole('checkbox', { name: 'Breakfast' })
    const log = (await dayLogsRepo.get(localDate()))!
    await dayLogsRepo.put({
      ...log,
      entries: [
        ...log.entries,
        {
          id: 'x1',
          name: 'Banana',
          planned: false,
          ticked: false,
          items: [{ itemId: 'i1', foodId: banana.id, foodName: 'Banana', grams: 100, per100: banana.per100 }],
        },
      ],
    })
    cleanup()
    renderToday()
    await user.click(await screen.findByRole('button', { name: 'Options for Banana' }))
    expect(screen.queryByRole('button', { name: 'Swap for another meal' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove from today' }))
    expect(await screen.findByRole('dialog', { name: 'Remove Banana?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Options for Banana' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Options for Banana' })).not.toBeInTheDocument())
  })

  it('explains that ticked and changed meals stay when switching day type', async () => {
    const user = userEvent.setup()
    await seedTrainingMeals([['Breakfast', 520]])
    renderToday()
    await user.click(await screen.findByRole('button', { name: 'Training day, change' }))
    expect(screen.getByText(/Meals you've ticked or changed, and extras, stay\./)).toBeInTheDocument()
  })
})

describe('PortionSheet details', () => {
  const food = (extra: Partial<Food> = {}): Food => ({
    id: 'f2',
    name: 'Greek yogurt',
    per100: nutrients(97, 9, 4, 2, 0),
    per: 'g',
    units: [{ label: 'cup', grams: 150 }],
    source: 'manual',
    updatedAt: 0,
    ...extra,
  })

  it('shows the unit amount with exact grams', async () => {
    const user = userEvent.setup()
    render(<PortionSheet food={food()} kcalLeftNow={980} onConfirm={() => {}} onClose={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'cup 150 g' }))
    const amount = screen.getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '1,5')
    expect(screen.getByText(/cups · 225 g/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add 225 g to today' })).toBeEnabled()
  })

  it('starts at 5 g when the serving is smaller than that', () => {
    render(
      <PortionSheet food={food({ units: [{ label: 'serving', grams: 2 }] })} kcalLeftNow={980} onConfirm={() => {}} onClose={() => {}} />,
    )
    expect(screen.getByRole('button', { name: 'Add 5 g to today' })).toBeEnabled()
  })

  it('shows plain text, not a button, when nothing fits', () => {
    render(<PortionSheet food={food()} kcalLeftNow={0} onConfirm={() => {}} onClose={() => {}} />)
    expect(screen.getByText('Nothing more fits today').closest('button')).toBeNull()
  })
})

describe('PortionSheet for a typed-totals meal food', () => {
  it('offers the portion unit', () => {
    const food: Food = {
      id: 'burger',
      name: 'Burger',
      per100: nutrients(725, 40, 60, 35, 5),
      per: 'g',
      units: [{ label: 'portion', grams: 100 }],
      source: 'manual',
      mealId: 'm1',
      updatedAt: 0,
    }
    render(<PortionSheet food={food} kcalLeftNow={980} onConfirm={() => {}} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: 'portion 100 g' })).toBeInTheDocument()
  })
})

describe('TodayPage on a fresh install', () => {
  it('uses the default training target, which matches its macros', async () => {
    renderToday()
    expect(await screen.findByTestId('hero')).toHaveTextContent('2,450 kcal left')
  })
})
