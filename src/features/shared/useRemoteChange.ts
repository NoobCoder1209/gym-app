import { useCallback, useEffect, useState } from 'react'
import { onRemoteChanges } from '../../sync/events'

/**
 * Whether a sync changed any of `keys` (`kind:id`) while this screen was open. `reset` clears it
 * after the screen reloaded the newer copy.
 */
export function useRemoteChange(keys: string[]): [changed: boolean, reset: () => void] {
  const [changed, setChanged] = useState(false)
  const joined = keys.join('|')
  useEffect(() => {
    if (!joined) return
    const watched = new Set(joined.split('|'))
    return onRemoteChanges((changedKeys) => {
      if (changedKeys.some((k) => watched.has(k))) setChanged(true)
    })
  }, [joined])
  return [changed, useCallback(() => setChanged(false), [])]
}
