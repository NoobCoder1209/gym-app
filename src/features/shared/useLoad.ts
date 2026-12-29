import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Runs an async loader on mount and whenever `deps` change. `reload()` runs it again.
 * Results from a stale run (deps changed meanwhile, or unmounted) are dropped.
 */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]): { data: T | undefined; reload: () => void } {
  const [data, setData] = useState<T>()
  const [tick, setTick] = useState(0)
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  const key = JSON.stringify(deps)

  useEffect(() => {
    let live = true
    void loadRef.current().then((v) => {
      if (live) setData(v)
    })
    return () => {
      live = false
    }
  }, [key, tick])

  return { data, reload: useCallback(() => setTick((t) => t + 1), []) }
}
