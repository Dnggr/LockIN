import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { DateStr } from '../tasks/dates'
import { moves } from '../ui/motion'
import type { Item } from './items'

/** More than this at once is a calendar being loaded or imported. */
const MAX_NEW = 45
const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)'
const place = (i: Item) => `${i.key}|${i.date}|${i.min}|${i.minutes}|${i.days}`

/** Other days slide in from their side, another view zooms in, and what was just added or dropped grows into its place. */
export function useCalendarMotion(root: RefObject<HTMLElement | null>, view: string, days: DateStr[], items: Item[], loaded: boolean): void {
  const last = useRef<{ view: string; from: DateStr; count: number; loaded: boolean; places: Set<string> } | null>(null)
  useLayoutEffect(() => {
    const before = last.current
    last.current = { view, from: days[0], count: days.length, loaded, places: new Set(items.map(place)) }
    if (!before || !root.current || !moves()) return
    const stage = root.current.querySelector<HTMLElement>('[data-stage]')
    if (before.view !== view) stage?.animate?.([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE })
    else if (before.from !== days[0]) stage?.animate?.([{ opacity: 0, transform: `translateX(${days[0] > before.from ? 32 : -32}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE })
    else if (before.loaded && before.count === days.length) {
      const fresh = new Set(items.filter((i) => !before.places.has(place(i))).map((i) => i.key))
      if (fresh.size === 0 || fresh.size > MAX_NEW) return
      for (const el of stage?.querySelectorAll<HTMLElement>('[data-key]') ?? []) {
        if (fresh.has(el.dataset.key!)) el.animate?.([{ opacity: 0.4, transform: 'scale(0.9)' }, { opacity: 1, transform: 'scale(1.03)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' })
      }
    }
  }, [root, view, days, items, loaded])
}
