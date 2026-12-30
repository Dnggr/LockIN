import { useLayoutEffect, useRef, type RefObject } from 'react'
import { moves } from './motion'

interface Spot { x: number; y: number }
/** More new rows than this at once is a list being loaded, not something the user added. */
const MAX_NEW = 3
/** Beyond this, measuring and moving costs more than it shows. */
const MAX_ROWS = 300
const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)'

/** Where `el` is in `host`. Step by step: a row that is moving is the offsetParent of the rows inside it. */
function spotIn(host: HTMLElement, el: HTMLElement): Spot {
  let x = 0
  let y = 0
  let at: Element | null = el
  while (at instanceof HTMLElement && at !== host && host.contains(at)) {
    x += at.offsetLeft
    y += at.offsetTop
    at = at.offsetParent
  }
  return at === host ? { x, y } : { x: x - host.offsetLeft, y: y - host.offsetTop }
}

/**
 * Rows of a list glide to their new places and new ones slide in. Call it in the component that renders the rows; each
 * row carries `attr` with its id. `box` is the list, or something inside it with `inside`. Another `scope` is another list.
 * Offsets, not screen positions: scrolling and running animations do not count as movement.
 */
export function useGlide(box: RefObject<HTMLElement | null>, attr: string, { scope = '', inside = false, still }: { scope?: string; inside?: boolean; still?: () => boolean } = {}): void {
  const last = useRef<{ scope: string; width: number; spots: Map<string, Spot> } | null>(null)
  const seen = useRef<ResizeObserver | null>(null)
  const watched = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const host = (inside ? box.current?.parentElement : box.current) ?? null
    const read = () => {
      const els = host && moves() && host.offsetHeight > 0 ? [...host.querySelectorAll<HTMLElement>(`[${attr}]`)] : []
      const rows = els.length > MAX_ROWS ? [] : els
      return { rows, spots: new Map(rows.map((el) => [el.getAttribute(attr)!, spotIn(host!, el)])) }
    }
    // Rows also move without a render here (a row that opens, a ghost that closes): keep the places current.
    if (watched.current !== host) {
      seen.current?.disconnect()
      watched.current = host
      seen.current = host && typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (last.current) last.current = { ...last.current, width: host.offsetWidth, spots: read().spots } }) : null
      if (host) seen.current?.observe(host)
    }
    const before = last.current
    const { rows, spots } = read()
    last.current = { scope, width: host?.offsetWidth ?? 0, spots }
    // A first look, another list, a new width, or rows the user just put in place by hand: nothing to show.
    if (!host || !before || before.scope !== scope || before.width !== host.offsetWidth || still?.()) return
    const fresh = rows.filter((el) => !before.spots.has(el.getAttribute(attr)!))
    const moved = new Map<Element, Spot>()
    for (const el of rows) {
      const id = el.getAttribute(attr)!
      const was = before.spots.get(id)
      if (!was) {
        if (fresh.length <= MAX_NEW) el.animate?.([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE })
        continue
      }
      const now = spots.get(id)!
      const own = { x: was.x - now.x, y: was.y - now.y }
      moved.set(el, own)
      // A row inside a row that moves is already carried along.
      const outer = moved.get(el.parentElement?.closest(`[${attr}]`) ?? el)
      const by = outer && outer !== own ? { x: own.x - outer.x, y: own.y - outer.y } : own
      if (by.x !== 0 || by.y !== 0) el.animate?.([{ transform: `translate(${by.x}px, ${by.y}px)` }, { transform: 'none' }], { duration: 240, easing: EASE })
    }
  })
  useLayoutEffect(() => () => { seen.current?.disconnect(); watched.current = null }, [])
}
