import { Dexie, type EntityTable, type Transaction } from 'dexie'
import { notifyLocalChange, SYNC_SOURCE } from '../sync/signal'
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

    // Any write to the synced tables, by any code path, schedules a push. Writes made by sync
    // itself (applyRemote marks its transaction) don't.
    const changed = (tx: Transaction) => {
      if ((tx as unknown as { source?: string }).source !== SYNC_SOURCE) notifyLocalChange()
    }
    for (const table of [this.foods, this.meals, this.dayTypes, this.dayLogs] as unknown as Dexie.Table[]) {
      table.hook('creating', (_key, _obj, tx) => changed(tx))
      table.hook('updating', (_mods, _key, _obj, tx) => changed(tx))
      table.hook('deleting', (_key, _obj, tx) => changed(tx))
    }
  }
}

export const db = new GymDb()
