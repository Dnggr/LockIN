import { repaintTheme } from '../layout/theme'
import { useCallback, useEffect, useRef, useState } from 'react'

const SAVED_MS = 900

/** The global quick-capture box. Talks only to `window.capture` (submit, hide, onShow). */
export function CaptureView() {
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [done, setDone] = useState('')
  // Bumped on every show: a reply to an older submit must not touch the new session.
  const token = useRef(0)
  const [error, setError] = useState('')

  const reset = useCallback(() => {
    token.current++
    repaintTheme()
    clearTimeout(timer.current)
    setText('')
    setState('idle')
    setError('')
    inputRef.current?.focus()
  }, [])

  // Every time the window is shown: a clean box with focus.
  useEffect(() => {
    window.capture?.onShow(reset)
    inputRef.current?.focus()
    return () => clearTimeout(timer.current)
  }, [reset])

  const submit = async () => {
    const value = text.trim()
    if (!value || state !== 'idle') return
    setState('saving')
    setError('')
    const mine = token.current
    let result: Awaited<ReturnType<NonNullable<typeof window.capture>['submit']>>
    try {
      result = await window.capture!.submit(value)
    } catch {
      result = { ok: false, message: 'Could not save. Try again.' }
    }
    if (mine !== token.current) return
    if (!result.ok) {
      setState('idle')
      setError(result.message)
      return
    }
    setState('saved')
    setDone(result.label)
    timer.current = setTimeout(() => {
      window.capture?.hide()
      reset()
    }, SAVED_MS)
  }

  return (
    <div
      className="flex h-dvh flex-col justify-center gap-2 border border-neutral-300 bg-white px-4 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          token.current++
          clearTimeout(timer.current)
          setState('idle')
          window.capture?.hide()
        }
      }}
    >
      <input
        ref={inputRef}
        aria-label="Capture"
        autoFocus
        maxLength={500}
        placeholder={'Capture a note — start with "t " for a task'}
        value={text}
        disabled={state === 'saved'}
        onChange={(e) => {
          setText(e.target.value)
          setError('')
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void submit()
          }
        }}
        className="block w-full rounded border border-neutral-300 bg-white px-3 py-2 text-base outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
      />
      <p aria-live="polite" className={`h-5 text-sm ${error ? 'text-red-600 dark:text-red-400' : 'text-neutral-500'}`}>
        {error || (state === 'saved' ? done : '')}
      </p>
    </div>
  )
}
