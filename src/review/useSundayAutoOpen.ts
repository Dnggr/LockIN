import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { usePagesStore } from '../notes/pagesStore'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { AUTO_OPEN_KEY } from './autoOpenKey'

export { AUTO_OPEN_KEY }

/** R6: on the first launch of a Sunday on this device, once the stores have loaded, open /review once. */
export function useSundayAutoOpen(): void {
  const navigate = useNavigate()
  const today = useToday()
  const pagesLoaded = usePagesStore((s) => s.loaded)
  const tasksLoaded = useTasksStore((s) => s.loaded)
  const ready = pagesLoaded && tasksLoaded
  useEffect(() => {
    if (!ready) return
    const [y, m, d] = today.split('-').map(Number)
    if (new Date(y, m - 1, d).getDay() !== 0) return
    if (localStorage.getItem(AUTO_OPEN_KEY) === today) return
    localStorage.setItem(AUTO_OPEN_KEY, today)
    navigate('/review')
  }, [ready, today, navigate])
}
