import { createElement, useEffect, useReducer, useState, type ComponentProps, type ComponentType } from 'react'

const btn = 'rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900'

/** Blank at first: files on the device load faster than a message can be read. */
function Loading() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 400)
    return () => clearTimeout(timer)
  }, [])
  return <p role="status" className="px-6 py-8 text-sm text-neutral-500">{slow ? 'Loading…' : ''}</p>
}

function Failed({ onRetry }: { onRetry(): void }) {
  return (
    <div role="alert" className="mx-auto max-w-xl space-y-4 px-6 py-8">
      <p>This page could not be loaded. Your notes and tasks are safe.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onRetry} className={btn}>Try again</button>
        {/* After an update the old file may be gone for good: only a fresh start finds the new one. */}
        <button type="button" onClick={() => location.reload()} className={btn}>Reload LockIN</button>
      </div>
    </div>
  )
}

/**
 * Screens in a file of their own, so the app starts without them. Once `preload` has finished they render at once,
 * like any component. Not React.lazy: it shows its fallback even for a loaded file, and holds it for a while.
 */
export function lazyScreens<M extends object>(load: () => Promise<M>) {
  let loaded: M | null = null
  let loading: Promise<void> | null = null

  const preload = (): Promise<void> =>
    (loading ??= load().then(
      (m) => { loaded = m },
      (err: unknown) => {
        loading = null // the next try asks again
        throw err
      },
    ))

  function screen<K extends keyof M>(name: K): ComponentType<M[K] extends ComponentType<infer P> ? P : never> {
    type Props = ComponentProps<ComponentType<object>>
    function Screen(props: Props) {
      const [failed, setFailed] = useState(false)
      const [attempt, retry] = useReducer((n: number) => n + 1, 0)
      const [, show] = useReducer((n: number) => n + 1, 0)
      useEffect(() => {
        if (loaded) return
        let here = true
        setFailed(false)
        preload().then(
          () => { if (here) show() },
          (err: unknown) => {
            console.error('Could not load a screen', err)
            if (here) setFailed(true)
          },
        )
        return () => { here = false }
      }, [attempt])
      if (loaded) return createElement(loaded[name] as ComponentType<Props>, props)
      return failed ? <Failed onRetry={retry} /> : <Loading />
    }
    return Screen as never
  }
  return { preload, screen }
}
