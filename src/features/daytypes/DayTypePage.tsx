import { useParams } from 'react-router'
import type { DayTypeId } from '../../core/types'
import { DAY_TYPE_NAMES } from '../shared/dayTypeNames'
import { PageHeader } from '../shared/ui'
import { DayTypeEditor } from './DayTypeEditor'

export function DayTypePage() {
  const { id } = useParams()
  const dayTypeId: DayTypeId = id === 'rest' ? 'rest' : 'training'
  return (
    <>
      <PageHeader title={DAY_TYPE_NAMES[dayTypeId]} back={{ to: '/plan', label: 'Plan' }} />
      <div className="px-5 pt-4 pb-6">
        <DayTypeEditor id={dayTypeId} />
      </div>
    </>
  )
}
