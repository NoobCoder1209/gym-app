import { db } from '../db/db'

/** Empties every table. Call in `beforeEach` of tests that touch the database. */
export async function resetDb(): Promise<void> {
  await Promise.all(db.tables.map((t) => t.clear()))
}
