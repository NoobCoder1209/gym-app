import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { sessionDiffers } from '../../core/training'
import { sessionsRepo } from '../../db/sessions'
import { onRemoteChanges } from '../../sync/events'
import { Button, PageHeader } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { useToday } from '../today/useToday'

/** At the gym ("gym-a"): today's session as a checklist, ticked off exercise by exercise. */
export function TrainingPage() {
  const navigate = useNavigate()
  const { log, actions } = useToday()
  const session = log?.session
  // The source session, to offer "Update from session" when it was edited after today copied it.
  const [sourceChanges, setSourceChanges] = useState(0)
  useEffect(
    () =>
      onRemoteChanges((keys) => {
        if (keys.some((k) => k.startsWith('session:'))) setSourceChanges((n) => n + 1)
      }),
    [],
  )
  const { data: source } = useLoad(
    async () => (session ? ((await sessionsRepo.get(session.sessionId)) ?? null) : null),
    [session?.sessionId, JSON.stringify(session), sourceChanges],
  )
  const canUpdate = !!session && !!source && source.deletedAt === undefined && sessionDiffers(session, source)

  if (!log) return <PageHeader title="Training" back={{ to: '/', label: 'Today' }} />
  if (!session) {
    return (
      <>
        <PageHeader title="Training" back={{ to: '/', label: 'Today' }} />
        <p className="px-5 pt-3 text-[14px] text-muted">No session today. Pick one from the training card on Today.</p>
      </>
    )
  }

  const done = session.exercises.filter((e) => e.done).length
  const total = session.exercises.length
  const pct = total ? (done / total) * 100 : 0

  return (
    <>
      <PageHeader title={session.name} back={{ to: '/', label: 'Today' }} />
      <div className="px-5 pb-6">
        <div className="mt-3 flex items-center gap-2.5">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#262a30]" aria-hidden="true">
            <i className="block h-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-[12px] text-secondary tabular-nums">
            {done} of {total} done
          </span>
        </div>

        <ul className="mt-1.5">
          {session.exercises.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={e.done}
                aria-label={`${e.name}, ${e.sets} × ${e.reps}`}
                onClick={() => void actions.toggleExercise(e.id)}
                className="flex min-h-14 w-full items-center gap-3 border-b border-divider py-3 text-left"
              >
                <span
                  className={`block size-[22px] shrink-0 rounded-full border-2 transition-colors ${
                    e.done ? 'border-accent bg-accent shadow-[inset_0_0_0_4px_var(--color-bg)]' : 'border-line'
                  }`}
                />
                <span className={`min-w-0 flex-1 truncate text-[15px] font-semibold ${e.done ? 'text-muted' : ''}`}>
                  {e.name}
                </span>
                <span className="shrink-0 text-[13px] text-secondary tabular-nums">
                  {e.sets} × {e.reps}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {canUpdate && (
          <Button variant="secondary" className="mt-4 w-full" onClick={() => void actions.refreshSession()}>
            Update from session
          </Button>
        )}
        <Button className="mt-3 w-full" onClick={() => navigate('/')}>
          Finish session
        </Button>
      </div>
    </>
  )
}
