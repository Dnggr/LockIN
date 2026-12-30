import { useEffect, useRef, useState, type RefObject } from 'react'
import type { DateStr } from '../tasks/dates'
import { clicked, drawn, moved, resized, sameWhen, type Spot, type When } from './drag'
import { DAY_MIN } from './eventModel'
import type { Item } from './items'

/** Height of an hour on the grid, in pixels. */
export const HOUR = 48
const MOUSE_PX = 5
const PRESS_MS = 250
const PRESS_PX = 8
/** This close to the edge of the hours, they scroll along. */
const EDGE = 36
/** And only after a moment there: passing over the edge on the way to a day must not move the hours. */
const EDGE_MS = 300

export interface Held { mode: 'move' | 'resize' | 'create'; item: Item | null; when: When }

interface Options {
  /** The item drawn with this key, wherever it is. */
  find(key: string): Item | undefined
  onMove(item: Item, when: When): void
  onCreate(when: When): void
}

/** The day under the pointer, and on the hour grid the minute. */
function spotAt(x: number, y: number): Spot | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')
  if (!el) return null
  const zone = el.dataset.drop as Spot['zone']
  const min = zone === 'time' ? ((y - el.getBoundingClientRect().top) / HOUR) * 60 : 0
  return { zone, day: el.dataset.day as DateStr, min: Math.min(DAY_MIN, Math.max(0, min)) }
}

/**
 * Everything the pointer does on the calendar, in one place: `data-drop` marks where something can be put,
 * `data-key` what can be picked up, `data-resize` its lower edge. Taps and clicks stay clicks: a drag starts
 * after 5 px with a mouse, or a press of 250 ms with a finger, so that a swipe still scrolls.
 */
export function useGridDrag(root: RefObject<HTMLElement | null>, options: Options): Held | null {
  const [held, setHeld] = useState<Held | null>(null)
  const latest = useRef(options)
  latest.current = options

  useEffect(() => {
    const el = root.current
    if (!el) return
    let start: { x: number; y: number; touch: boolean; spot: Spot; item: Item | null; mode: Held['mode']; over: boolean } | null = null
    let now: Held | null = null
    let press: ReturnType<typeof setTimeout> | null = null
    let frame = 0
    let last = { x: 0, y: 0 }
    let atEdge = 0

    const show = (next: Held | null) => {
      now = next
      setHeld(next)
    }
    const update = () => {
      if (!start || !now) return
      const to = spotAt(last.x, last.y)
      if (!to) return
      start.over = true
      const { mode, item, spot } = start
      if (mode === 'resize' && to.zone !== 'time') return
      // Drawing stays in the row it began in.
      if (mode === 'create' && (to.zone === 'time') !== (spot.zone === 'time')) return
      const when = mode === 'create' ? drawn(spot, to) : mode === 'resize' ? resized(item!, to) : moved(item!, spot, to)
      if (!sameWhen(when, now.when)) show({ ...now, when })
    }
    const scroll = () => {
      frame = requestAnimationFrame(scroll)
      const box = el.querySelector<HTMLElement>('[data-scroll]')
      const top = box?.querySelector<HTMLElement>('[data-scroll-top]')?.getBoundingClientRect().bottom
      if (!box || top === undefined) return
      const { bottom } = box.getBoundingClientRect()
      const by = last.y > bottom - EDGE ? 8 : last.y > top && last.y < top + EDGE ? -8 : 0
      if (by === 0) {
        atEdge = 0
        return
      }
      atEdge ||= performance.now()
      if (performance.now() - atEdge < EDGE_MS) return
      box.scrollTop += by
      update()
    }
    const begin = () => {
      if (!start) return
      const { item, spot, mode } = start
      const when = item ? { date: item.date, min: item.min, minutes: item.minutes, days: item.days } : clicked(spot)
      show({ mode, item, when })
      document.getSelection()?.removeAllRanges()
      frame = requestAnimationFrame(scroll)
      if (!start.touch) update()
    }
    const reset = () => {
      if (press !== null) clearTimeout(press)
      press = null
      cancelAnimationFrame(frame)
      atEdge = 0
      start = null
      if (now) show(null)
    }

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Element)) return
      const holder = e.target.closest<HTMLElement>('[data-key]')
      const item = holder ? latest.current.find(holder.dataset.key!) : undefined
      if (holder && !item) return
      if (!item && e.target.closest('button,a,input,select')) return
      const under = spotAt(e.clientX, e.clientY)
      // From the list beside the calendar: picked up on no day.
      const spot = under ?? (item ? { zone: 'lane' as const, day: item.date, min: 0 } : null)
      if (!spot) return
      // The scrollbar of a full all-day row.
      const zone = e.target.closest<HTMLElement>('[data-drop]')
      if (!item && zone && zone.clientWidth > 0 && e.clientX - zone.getBoundingClientRect().left - zone.clientLeft > zone.clientWidth) return
      const touch = e.pointerType === 'touch'
      start = { x: e.clientX, y: e.clientY, touch, spot, item: item ?? null, mode: !item ? 'create' : e.target.closest('[data-resize]') ? 'resize' : 'move', over: false }
      last = { x: e.clientX, y: e.clientY }
      if (touch) press = setTimeout(begin, PRESS_MS)
    }
    const move = (e: PointerEvent) => {
      if (!start || !e.isPrimary) return
      // Let go outside the window.
      if (!start.touch && e.buttons === 0) return reset()
      last = { x: e.clientX, y: e.clientY }
      if (now) return update()
      const far = Math.hypot(e.clientX - start.x, e.clientY - start.y)
      if (start.touch) {
        if (far > PRESS_PX) reset()
      } else if (far >= MOUSE_PX) begin()
    }
    const up = (e: PointerEvent) => {
      if (!start || !e.isPrimary) return
      const done = now
      const { item, mode, over } = start
      reset()
      if (!done) return
      // The click that follows the release is not one.
      const swallow = (c: MouseEvent) => {
        c.stopPropagation()
        c.preventDefault()
      }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50)
      if (mode === 'create') latest.current.onCreate(done.when)
      // One from the list has no place yet: put on its own day it still gets one.
      else if (item && over && (item.key.startsWith('plan:') || !sameWhen(done.when, item))) latest.current.onMove(item, done.when)
    }
    /** While something is held, a finger moves it and not the page. */
    const touchMove = (e: TouchEvent) => { if (now && e.cancelable) e.preventDefault() }
    const menu = (e: Event) => { if (start?.touch) e.preventDefault() }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !now) return
      e.preventDefault()
      e.stopPropagation()
      reset()
    }

    el.addEventListener('pointerdown', down)
    el.addEventListener('touchmove', touchMove, { passive: false })
    el.addEventListener('contextmenu', menu)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', reset)
    window.addEventListener('keydown', key, { capture: true })
    return () => {
      reset()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('touchmove', touchMove)
      el.removeEventListener('contextmenu', menu)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', reset)
      window.removeEventListener('keydown', key, { capture: true })
    }
  }, [root])

  return held
}

/** Where a click on empty space was, or null when it was on something. */
export function clickSpot(e: { target: EventTarget | null; clientX: number; clientY: number }): Spot | null {
  if (!(e.target instanceof Element) || e.target.closest('button,a,input,select') || !e.target.closest('[data-drop]')) return null
  return spotAt(e.clientX, e.clientY)
}
