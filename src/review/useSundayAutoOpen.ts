import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { usePagesStore } from '../notes/pagesStore'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { AUTO_OPEN_KEY } from './autoOpenKey'

export { AUTO_OPEN_KEY }

const BUSY_MS = 60_000

/**
 * R6: on the first launch of a Sunday on this device, once the stores have loaded, open /review once.
 * Never while the user is at work (a slow start, or midnight): then the next launch that day opens it.
 */
export function useSundayAutoOpen(): void {
  const navigate = useNavigate()
  const today = useToday()
  const pagesLoaded = usePagesStore((s) => s.loaded)
  const tasksLoaded = useTasksStore((s) => s.loaded)
  const ready = pagesLoaded && tasksLoaded
  const lastInput = useRef(-Infinity)
  useEffect(() => {
    const touched = () => { lastInput.current = Date.now() }
    const events = ['pointerdown', 'keydown', 'input'] as const
    for (const e of events) window.addEventListener(e, touched, true)
    return () => { for (const e of events) window.removeEventListener(e, touched, true) }
  }, [])
  useEffect(() => {
    if (!ready) return
    const [y, m, d] = today.split('-').map(Number)
    if (new Date(y, m - 1, d).getDay() !== 0) return
    if (localStorage.getItem(AUTO_OPEN_KEY) === today) return
    if (Date.now() - lastInput.current < BUSY_MS) return
    localStorage.setItem(AUTO_OPEN_KEY, today)
    navigate('/review')
  }, [ready, today, navigate])
}
