import { useEffect, useRef, useState } from 'react'
import { newId } from '../../core/id'
import type { Exercise, TrainingSession } from '../../core/types'
import { db } from '../../db/db'
import { sessionsRepo } from '../../db/sessions'
import { CloseIcon, DownIcon, PlusIcon, UpIcon } from '../shared/icons'
import { StaleBanner } from '../shared/StaleBanner'
import { Button, TextField } from '../shared/ui'
import { useRemoteChange } from '../shared/useRemoteChange'

type Row = { id: string; name: string; sets: string; reps: string }

/** Limits of the editor only; stored data just needs positive whole numbers. */
const SETS = { min: 1, max: 20 }
const REPS = { min: 1, max: 100 }

function count(raw: string, { min, max }: { min: number; max: number }): number | null {
  const t = raw.trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n >= min && n <= max ? n : null
}

type Props = { session?: TrainingSession; onSaved?: (s: TrainingSession) => void }

/** The session editor, guarded against saving over a copy a sync changed while it was open. */
export function SessionEditor(props: Props) {
  const [session, setSession] = useState(props.session)
  const [version, setVersion] = useState(0)
  const [changed, reset] = useRemoteChange(session ? [`session:${session.id}`] : [])
  const [staleOnSave, setStaleOnSave] = useState(false)
  const stale = changed || staleOnSave
  async function reload() {
    if (session) setSession((await sessionsRepo.get(session.id)) ?? session)
    setVersion((v) => v + 1)
    setStaleOnSave(false)
    reset()
  }
  return (
    <>
      {stale && <StaleBanner onReload={() => void reload()} />}
      <Fields key={version} session={session} onSaved={props.onSaved} blocked={stale} onStale={() => setStaleOnSave(true)} />
    </>
  )
}

function Fields({
  session,
  onSaved,
  blocked,
  onStale,
}: Props & { blocked: boolean; onStale: () => void }) {
  const [name, setName] = useState(session?.name ?? '')
  // Exercise ids are kept through edits and reordering; only "Add exercise" makes a new one.
  const [rows, setRows] = useState<Row[]>(() =>
    (session?.exercises ?? []).map((e) => ({ id: e.id, name: e.name, sets: String(e.sets), reps: String(e.reps) })),
  )
  const [saving, setSaving] = useState(false)

  const parsed = rows.map((r) => ({ ...r, setsN: count(r.sets, SETS), repsN: count(r.reps, REPS) }))
  const valid =
    name.trim() !== '' && parsed.every((r) => r.name.trim() !== '' && r.setsN !== null && r.repsN !== null)

  const edit = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const moveButtons = useRef(new Map<string, HTMLButtonElement | null>())
  const move = (i: number, by: -1 | 1) => {
    const id = rows[i].id
    const to = i + by
    setRows((rs) => {
      const next = [...rs]
      ;[next[i], next[i + by]] = [next[i + by], next[i]]
      return next
    })
    // Focus follows the moved row: browsers drop it when React moves the row's nodes. Normally it
    // goes back to the same button; at the top (or bottom) that button turns disabled, so it goes
    // to the row's other move button.
    const atEdge = by === -1 ? to === 0 : to === rows.length - 1
    const same = by === -1 ? 'up' : 'down'
    const other = by === -1 ? 'down' : 'up'
    focusNext.current = `${id}:${atEdge ? other : same}`
  }
  const focusNext = useRef<string | null>(null)
  useEffect(() => {
    if (!focusNext.current) return
    moveButtons.current.get(focusNext.current)?.focus()
    focusNext.current = null
  }, [rows])

  async function save() {
    if (!valid || saving || blocked) return
    setSaving(true)
    try {
      const exercises: Exercise[] = parsed.map((r) => ({ id: r.id, name: r.name.trim(), sets: r.setsN!, reps: r.repsN! }))
      const saved = await db.transaction('rw', db.sessions, async () => {
        // Never save over a newer copy than the one this editor opened.
        if (session) {
          const stored = await db.sessions.get(session.id)
          if (stored && stored.updatedAt !== session.updatedAt) return null
        }
        return sessionsRepo.put({ ...(session ? { id: session.id } : {}), name: name.trim(), exercises })
      })
      if (!saved) return onStale()
      onSaved?.(saved)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Back" autoComplete="off" />

      <section>
        <h2 className="mb-1 text-[13px] font-bold text-secondary">Exercises</h2>
        {rows.length === 0 && <p className="py-3 text-[14px] text-muted">No exercises yet.</p>}
        <ol>
          {parsed.map((r, i) => {
            const label = r.name.trim() || `exercise ${i + 1}`
            const field = (invalid: boolean) =>
              `min-h-11 rounded-xl border bg-chip px-2.5 text-[15px] text-text tabular-nums outline-none ${
                invalid ? 'border-warn' : 'border-transparent focus:border-accent'
              }`
            return (
              <li key={r.id} className="border-b border-divider py-2.5">
                <div className="flex items-center gap-1">
                  <input
                    aria-label={`Exercise ${i + 1} name`}
                    placeholder="Exercise"
                    value={r.name}
                    onChange={(e) => edit(r.id, { name: e.target.value })}
                    className={`min-w-0 flex-1 ${field(r.name.trim() === '')}`}
                  />
                  <button
                    type="button"
                    ref={(el) => {
                      moveButtons.current.set(`${r.id}:up`, el)
                    }}
                    aria-label={`Move ${label} up`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    className="flex size-11 items-center justify-center text-muted disabled:opacity-30"
                  >
                    <UpIcon size={18} />
                  </button>
                  <button
                    type="button"
                    ref={(el) => {
                      moveButtons.current.set(`${r.id}:down`, el)
                    }}
                    aria-label={`Move ${label} down`}
                    disabled={i === rows.length - 1}
                    onClick={() => move(i, 1)}
                    className="flex size-11 items-center justify-center text-muted disabled:opacity-30"
                  >
                    <DownIcon size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${label}`}
                    onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
                    className="flex size-11 items-center justify-center text-muted"
                  >
                    <CloseIcon size={18} />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2 text-[13px] text-muted">
                  <input
                    aria-label={`Exercise ${i + 1} sets`}
                    inputMode="numeric"
                    value={r.sets}
                    onChange={(e) => edit(r.id, { sets: e.target.value })}
                    className={`w-16 text-center ${field(r.setsN === null)}`}
                  />
                  <span>sets ×</span>
                  <input
                    aria-label={`Exercise ${i + 1} reps`}
                    inputMode="numeric"
                    value={r.reps}
                    onChange={(e) => edit(r.id, { reps: e.target.value })}
                    className={`w-16 text-center ${field(r.repsN === null)}`}
                  />
                  <span>reps</span>
                </div>
              </li>
            )
          })}
        </ol>
        <button
          type="button"
          onClick={() => setRows((rs) => [...rs, { id: newId(), name: '', sets: '3', reps: '10' }])}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-line font-semibold text-secondary"
        >
          <PlusIcon size={16} />
          Add exercise
        </button>
        <p className="mt-2 text-[12px] text-muted">
          1 to {SETS.max} sets and 1 to {REPS.max} reps.
        </p>
      </section>

      <Button disabled={!valid || saving || blocked} onClick={() => void save()} className="w-full">
        Save session
      </Button>
    </div>
  )
}
