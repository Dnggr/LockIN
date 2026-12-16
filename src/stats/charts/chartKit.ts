import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { DateStr } from '../../tasks/dates'

// One shared geometry: a responsive viewBox (scales to the card, never scrolls) and hairline chrome.
export const W = 340
export const H = 170
export const L = 34
export const R = 14
export const T = 14
export const B = 24
export const PW = W - L - R
export const PH = H - T - B

export const AXIS_TEXT = 'fill-neutral-500 dark:fill-neutral-400 text-[10px]'
export const GRID = 'stroke-neutral-200 dark:stroke-neutral-800'
export const BASELINE = 'stroke-neutral-300 dark:stroke-neutral-700'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const parts = (d: DateStr) => d.split('-').map(Number) as [number, number, number]
export const monthDay = (d: DateStr) => { const [, m, day] = parts(d); return `${MONTHS[m - 1]} ${day}` }
export const weekday = (d: DateStr) => { const [y, m, day] = parts(d); return WEEKDAYS[new Date(y, m - 1, day).getDay()] }
/** `Wed, Dec 16`: the tooltip and table label. */
export const longDay = (d: DateStr) => `${weekday(d)}, ${monthDay(d)}`
/** The label a date gets on the x axis. */
export const tickLabel = (d: DateStr, n: number) => (n <= 7 ? weekday(d) : monthDay(d))

/** Which x positions get a label: every day for a week, else an even stride that always labels the last day. */
export function labelIndexes(n: number): number[] {
  const step = n <= 7 ? 1 : n <= 30 ? 7 : 15
  return Array.from({ length: n }, (_, i) => i).filter((i) => (n - 1 - i) % step === 0)
}

export const fmtNum = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(1))

export function fmtMinutes(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`
}

export interface HoverApi {
  index: number | null
  svgProps: {
    tabIndex: 0
    onPointerMove(e: PointerEvent<SVGSVGElement>): void
    onPointerDown(e: PointerEvent<SVGSVGElement>): void
    onPointerLeave(e: PointerEvent<SVGSVGElement>): void
    onKeyDown(e: KeyboardEvent<SVGSVGElement>): void
    onFocus(e: React.FocusEvent<SVGSVGElement>): void
    onBlur(): void
  }
}

/**
 * Hover and keyboard focus for a plot of `count` equal columns that starts at `left` and is `width` wide
 * in viewBox units. The pointer finds the nearest column, so the hit target is the whole column.
 * Tap works on touch; arrow keys move on focus.
 */
export function useHover(count: number, vbWidth: number, left: number, width: number): HoverApi {
  const [index, setIndex] = useState<number | null>(null)
  const touched = useRef(false)
  const at = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const vx = ((e.clientX - r.left) / r.width) * vbWidth
    return Math.max(0, Math.min(count - 1, Math.floor(((vx - left) / width) * count)))
  }
  return {
    index: index !== null && index < count ? index : null,
    svgProps: {
      tabIndex: 0,
      onPointerMove: (e) => { touched.current = true; setIndex(at(e)) },
      onPointerDown: (e) => { touched.current = true; setIndex(at(e)) },
      onPointerLeave: (e) => { if (e.pointerType === 'mouse') setIndex(null) },
      onKeyDown: (e) => {
        if (count === 0) return
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (e.key === 'Escape') return setIndex(null)
        if (dir === 0) return
        e.preventDefault()
        setIndex((i) => Math.max(0, Math.min(count - 1, (i ?? count - 1) + dir)))
      },
      onFocus: (e) => { if (e.currentTarget.matches(':focus-visible')) setIndex((i) => i ?? count - 1) },
      onBlur: () => { touched.current = false; setIndex(null) },
    },
  }
}
