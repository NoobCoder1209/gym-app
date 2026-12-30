import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { sessionsRepo } from '../../db/sessions'
import { ChevronRight, PlusIcon } from '../shared/icons'
import { Button, ConfirmSheet, PageHeader } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { SessionEditor } from './SessionEditor'
import { exerciseCount } from './text'

export function SessionListPage() {
  const { data } = useLoad(async () => (await sessionsRepo.all()).sort((a, b) => a.name.localeCompare(b.name)), [])
  return (
    <>
      <PageHeader
        title="Training sessions"
        back={{ to: '/plan', label: 'Plan' }}
        action={
          <Link to="/plan/sessions/new" className="flex min-h-11 items-center gap-1 font-bold text-accent">
            <PlusIcon size={18} />
            New
          </Link>
        }
      />
      <div className="px-5 pt-3">
        {data && data.length === 0 && (
          <p className="mt-6 text-center text-[14px] text-muted">
            No sessions yet. A session is a list of exercises, like Chest or Back.
          </p>
        )}
        <ul>
          {data?.map((s) => (
            <li key={s.id}>
              <Link
                to={`/plan/sessions/${s.id}`}
                className="flex min-h-14 items-center justify-between gap-3 border-b border-divider py-2.5"
              >
                <span className="truncate font-semibold">{s.name}</span>
                <span className="flex shrink-0 items-center gap-1 text-[13px] text-muted">
                  {exerciseCount(s.exercises.length)}
                  <ChevronRight size={14} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

export function SessionEditPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const isNew = id === undefined
  const [confirming, setConfirming] = useState(false)
  const { data } = useLoad(async () => (isNew ? null : ((await sessionsRepo.get(id)) ?? null)), [id])

  return (
    <>
      <PageHeader title={isNew ? 'New session' : 'Edit session'} back={{ to: '/plan/sessions', label: 'Sessions' }} />
      <div className="px-5 pt-4 pb-6">
        {(isNew || data) && (
          <SessionEditor key={data?.id ?? 'new'} session={data ?? undefined} onSaved={() => navigate('/plan/sessions')} />
        )}
        {!isNew && data === null && <p className="text-muted">This session no longer exists.</p>}
        {data && (
          <Button variant="danger" className="mt-3 w-full" onClick={() => setConfirming(true)}>
            Delete session
          </Button>
        )}
        {data && confirming && (
          <ConfirmSheet
            title={`Delete ${data.name}?`}
            body="Days already logged keep it."
            confirmLabel="Delete"
            onClose={() => setConfirming(false)}
            onConfirm={async () => {
              await sessionsRepo.remove(data.id)
              navigate('/plan/sessions')
            }}
          />
        )}
      </div>
    </>
  )
}
