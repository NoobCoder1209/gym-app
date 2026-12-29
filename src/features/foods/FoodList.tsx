import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Food } from '../../core/types'
import { foodsRepo } from '../../db/foods'
import { foodName, per100Label } from '../shared/foodText'
import { ChevronRight, PlusIcon, SearchIcon } from '../shared/icons'
import { Button, ConfirmSheet, PageHeader } from '../shared/ui'
import { useLoad } from '../shared/useLoad'
import { FoodForm } from './FoodForm'

export function SearchBox({ value, onChange, label = 'Search your foods' }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-xl bg-chip px-3 text-muted focus-within:ring-2 focus-within:ring-accent">
      <SearchIcon size={16} />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-0 bg-transparent py-2 text-text outline-none placeholder:text-muted"
        autoComplete="off"
        enterKeyHint="search"
      />
    </label>
  )
}

export function FoodRows({ foods, onPick, hrefFor }: { foods: Food[]; onPick?: (f: Food) => void; hrefFor?: (f: Food) => string }) {
  return (
    <ul>
      {foods.map((f) => {
        const body = (
          <>
            <div className="min-w-0">
              <div className="truncate font-semibold">{foodName(f)}</div>
              {f.nameOriginal && f.nameOriginal !== f.name && (
                <div className="truncate text-[12px] text-muted">{f.nameOriginal}</div>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 text-[13px] text-muted tabular-nums">
              {per100Label(f)}
              {hrefFor && <ChevronRight size={14} />}
            </span>
          </>
        )
        const cls = 'flex min-h-12 w-full items-center justify-between gap-3 border-b border-divider py-2.5 text-left'
        return (
          <li key={f.id}>
            {hrefFor ? (
              <Link to={hrefFor(f)} className={cls}>
                {body}
              </Link>
            ) : (
              <button type="button" className={cls} onClick={() => onPick?.(f)}>
                {body}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function FoodListPage() {
  const [q, setQ] = useState('')
  const { data: foods } = useLoad(() => foodsRepo.search(q), [q])
  const sorted = [...(foods ?? [])].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <>
      <PageHeader
        title="Foods"
        back={{ to: '/plan', label: 'Plan' }}
        action={
          <Link to="/plan/foods/new" className="flex min-h-11 items-center gap-1 font-bold text-accent">
            <PlusIcon size={18} />
            New
          </Link>
        }
      />
      <div className="px-5 pt-3">
        <SearchBox value={q} onChange={setQ} />
        {foods && sorted.length === 0 && (
          <p className="mt-6 text-center text-[14px] text-muted">
            {q ? 'No food matches that.' : 'No foods yet. Scan a barcode or add one by hand.'}
          </p>
        )}
        <div className="mt-2">
          <FoodRows foods={sorted} hrefFor={(f) => `/plan/foods/${f.id}`} />
        </div>
      </div>
    </>
  )
}

export function FoodEditPage() {
  const [confirming, setConfirming] = useState(false)
  const { id } = useParams()
  const navigate = useNavigate()
  const isNew = id === undefined
  const { data } = useLoad(async () => (isNew ? null : ((await foodsRepo.get(id)) ?? null)), [id])

  return (
    <>
      <PageHeader title={isNew ? 'New food' : 'Edit food'} back={{ to: '/plan/foods', label: 'Foods' }} />
      <div className="px-5 pt-4">
        {(isNew || data) && (
          <FoodForm key={data?.id ?? 'new'} initial={data ?? undefined} onSaved={() => navigate('/plan/foods')} />
        )}
        {!isNew && data === null && <p className="text-muted">This food no longer exists.</p>}
        {data && (
          <Button variant="danger" className="mt-3 w-full" onClick={() => setConfirming(true)}>
            Delete food
          </Button>
        )}
        {data && confirming && (
          <ConfirmSheet
            title={`Delete ${data.name}?`}
            body="Past days keep what you ate. Meals that use it no longer count it."
            confirmLabel="Delete"
            onClose={() => setConfirming(false)}
            onConfirm={async () => {
              await foodsRepo.remove(data.id)
              navigate('/plan/foods')
            }}
          />
        )}
      </div>
    </>
  )
}
