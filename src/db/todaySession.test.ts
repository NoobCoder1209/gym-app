import { beforeEach, describe, expect, it } from 'vitest'
import { buildDayLog } from '../core/day'
import { resetDb } from '../test/db'
import { nutrients, seedFood } from '../test/seed'
import { db } from './db'
import { dayTypesRepo } from './dayTypes'
import { mealsRepo } from './meals'
import { applySession, sessionChange } from './todaySession'

beforeEach(resetDb)

async function seedDays() {
  const oats = await seedFood('Oats', nutrients(400))
  const breakfast = await mealsRepo.put({ name: 'Breakfast', items: [{ foodId: oats.id, grams: 100 }] })
  const soup = await mealsRepo.put({ name: 'Soup', items: [{ foodId: oats.id, grams: 50 }] })
  await dayTypesRepo.put({ ...(await dayTypesRepo.get('training')), mealIds: [breakfast.id] })
  await dayTypesRepo.put({ ...(await dayTypesRepo.get('rest')), mealIds: [soup.id] })
  const foods = new Map((await db.foods.toArray()).map((f) => [f.id, f]))
  const meals = await mealsRepo.all()
  return { foods, meals }
}

describe('sessionChange', () => {
  it('decides on swapping meals from the stored day it is applied to, not the one seen when picking', async () => {
    const { foods, meals } = await seedDays()
    // Picked "Rest" while the day was training…
    const { fn } = await sessionChange(null)
    // …but by the time it's applied the stored day is already rest (another device, another tab).
    const restDay = buildDayLog('2026-12-30', await dayTypesRepo.get('rest'), meals, foods)
    const kept = fn(restDay)
    expect(kept.entries.map((e) => e.id)).toEqual(restDay.entries.map((e) => e.id))

    // On a training day the same change does swap the untouched meals.
    const trainingDay = buildDayLog('2026-12-30', await dayTypesRepo.get('training'), meals, foods)
    const swapped = fn(trainingDay)
    expect(swapped.dayType).toBe('rest')
    expect(swapped.entries.map((e) => e.name)).toEqual(['Soup'])
  })
})

describe('applySession', () => {
  it('does nothing when there is no day', async () => {
    await seedDays()
    await applySession('2026-12-30', null)
    expect(await db.dayLogs.get('2026-12-30')).toBeUndefined()
  })
})

describe('applySession and the targets snapshot', () => {
  it('a stored day switched to a session takes the training targets, and rest the rest ones', async () => {
    const { foods, meals } = await seedDays()
    await db.dayLogs.put(buildDayLog('2026-12-30', await dayTypesRepo.get('rest'), meals, foods))
    const session = { id: 's', name: 'Back', exercises: [], updatedAt: 1 }
    await db.sessions.put(session)
    await applySession('2026-12-30', 's')
    expect((await db.dayLogs.get('2026-12-30'))?.targets).toEqual((await dayTypesRepo.get('training')).targets)
    await applySession('2026-12-30', null)
    expect((await db.dayLogs.get('2026-12-30'))?.targets).toEqual((await dayTypesRepo.get('rest')).targets)
  })
})
