import { useEffect, useState } from 'react'
import { todayStr, type DateStr } from './dates'

/**
 * Today's local date. The app stays open past midnight, so it is re-read every 60 s and when the
 * page becomes visible; it only re-renders when the date actually changed.
 */
export function useToday(): DateStr {
  const [today, setToday] = useState(todayStr)
  useEffect(() => {
    const check = () => setToday(todayStr())
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    const id = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return today
}
