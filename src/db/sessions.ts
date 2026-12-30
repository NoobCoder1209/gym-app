import { newId } from '../core/id'
import type { TrainingSession } from '../core/types'
import { db } from './db'
import { stamp } from './stamp'

export type SessionInput = Omit<TrainingSession, 'id' | 'updatedAt'> & { id?: string }

export const sessionsRepo = {
  async put(input: SessionInput): Promise<TrainingSession> {
    return db.transaction('rw', db.sessions, async () => {
      const id = input.id ?? newId()
      const existing = input.id ? await db.sessions.get(id) : undefined
      const session: TrainingSession = { ...input, id, updatedAt: stamp(existing) }
      await db.sessions.put(session)
      return session
    })
  },

  /** Returns the record even when soft-deleted. */
  get(id: string): Promise<TrainingSession | undefined> {
    return db.sessions.get(id)
  },

  async all(): Promise<TrainingSession[]> {
    return (await db.sessions.toArray()).filter((s) => s.deletedAt === undefined)
  },

  /**
   * Soft delete. The schedule keeps the id, and shows that day as "Rest (session deleted)";
   * days already logged keep their copy of the session.
   */
  async remove(id: string): Promise<void> {
    await db.transaction('rw', db.sessions, async () => {
      const existing = await db.sessions.get(id)
      if (!existing) return
      await db.sessions.put({ ...existing, deletedAt: Date.now(), updatedAt: stamp(existing) })
    })
  },
}
