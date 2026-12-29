import { useState } from 'react'
import { Link } from 'react-router'
import type { Food } from '../../core/types'
import { foodsRepo } from '../../db/foods'
import { FoodRows, SearchBox } from '../foods/FoodList'
import { useLoad } from '../shared/useLoad'

/** Search the food library and pick one. */
export function FoodPicker({ onPick }: { onPick: (food: Food) => void }) {
  const [q, setQ] = useState('')
  const { data } = useLoad(() => foodsRepo.search(q), [q])
  const foods = [...(data ?? [])].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div>
      <SearchBox value={q} onChange={setQ} />
      <div className="mt-1 max-h-[55dvh] overflow-y-auto">
        <FoodRows foods={foods} onPick={onPick} />
        {data && foods.length === 0 && (
          <p className="py-6 text-center text-[14px] text-muted">
            {q ? 'No food matches that.' : 'Your food library is empty.'}{' '}
            <Link to="/scan" className="font-semibold text-accent">
              Add food
            </Link>
          </p>
        )}
      </div>
    </div>
  )
}
