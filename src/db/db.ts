import { Dexie, type EntityTable } from 'dexie'
import type { DayLog, DayType, Food, Meal } from '../core/types'

export type SyncMeta = { key: string; updatedAt: number }
export type SyncStateRow = { name: string; value: string | number }

export class GymDb extends Dexie {
  foods!: EntityTable<Food, 'id'>
  meals!: EntityTable<Meal, 'id'>
  dayTypes!: EntityTable<DayType, 'id'>
  dayLogs!: EntityTable<DayLog, 'date'>
  /** `kind:id` -> the updatedAt last pushed to or pulled from the server. */
  syncMeta!: EntityTable<SyncMeta, 'key'>
  /** Named values for sync: `pullCursor`, `lastSyncedAt`. */
  syncState!: EntityTable<SyncStateRow, 'name'>

  constructor(name = 'gym') {
    super(name)
    // Names are searched in JS (the library is small), so they are not indexed.
    this.version(1).stores({
      foods: 'id, barcode, updatedAt',
      meals: 'id, updatedAt',
      dayTypes: 'id',
      dayLogs: 'date',
    })
    // Plan 2: sync bookkeeping. The four existing tables are unchanged.
    this.version(2).stores({
      syncMeta: 'key',
      syncState: 'name',
    })
  }
}

export const db = new GymDb()
