import type { TrainingSession } from '../../core/types'
import { sessionsRepo } from '../../db/sessions'
import { Sheet } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { exerciseCount } from './text'

/** The sessions plus Rest, as rows. Shared by Today and the weekly schedule. */
export function SessionOptions({
  current,
  onPick,
  sessions,
}: {
  current: string | null
  onPick: (sessionId: string | null) => void
  sessions: TrainingSession[]
}) {
  const row = 'flex min-h-12 w-full items-center justify-between gap-3 border-b border-divider py-2.5 text-left'
  return (
    <ul>
      {sessions.map((s) => (
        <li key={s.id}>
          <button type="button" className={row} aria-current={s.id === current || undefined} onClick={() => onPick(s.id)}>
            <span className={`font-semibold ${s.id === current ? 'text-accent' : ''}`}>{s.name}</span>
            <span className="text-[13px] text-muted">{exerciseCount(s.exercises.length)}</span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" className={row} aria-current={current === null || undefined} onClick={() => onPick(null)}>
          <span className={`font-semibold ${current === null ? 'text-accent' : ''}`}>Rest</span>
          <span className="text-[13px] text-muted">No training</span>
        </button>
      </li>
    </ul>
  )
}

/** "Change today's session": pick a session (training day) or Rest. */
export function SessionPickerSheet({
  title,
  current,
  onPick,
  onClose,
}: {
  title: string
  current: string | null
  onPick: (sessionId: string | null) => void
  onClose: () => void
}) {
  const { data } = useLoad(async () => (await sessionsRepo.all()).sort((a, b) => a.name.localeCompare(b.name)), [])
  return (
    <Sheet label={title} onClose={onClose}>
      <h2 className="text-[19px] font-bold">{title}</h2>
      {data && data.length === 0 && (
        <p className="py-3 text-[14px] text-muted">No sessions yet. Create them under Plan, Training sessions.</p>
      )}
      <div className="mt-2">{data && <SessionOptions sessions={data} current={current} onPick={onPick} />}</div>
    </Sheet>
  )
}
