import type { DateStr } from '../tasks/dates'
import { inLane, itemEnd, onDay, type Item } from './items'

/** Shorter than this is drawn this tall, so it is counted as this long when looking for overlaps. */
export const MIN_SHOWN = 24

/** Side by side: `left` and `width` as parts of the column. An item takes the free room to its right. */
export function columns(parts: { from: number; to: number }[]): { left: number; width: number }[] {
  const ends = parts.map((p) => Math.max(p.to, p.from + MIN_SHOWN))
  const order = parts.map((_, i) => i).sort((a, b) => parts[a].from - parts[b].from || ends[b] - ends[a] || a - b)
  const col: number[] = []
  const out: { left: number; width: number }[] = []
  const meets = (a: number, b: number) => parts[a].from < ends[b] && parts[b].from < ends[a]
  let group: number[] = []
  let groupEnd = -1
  const close = () => {
    const n = Math.max(...group.map((i) => col[i])) + 1
    for (const i of group) {
      let right = col[i] + 1
      while (right < n && !group.some((j) => col[j] === right && meets(i, j))) right++
      out[i] = { left: col[i] / n, width: (right - col[i]) / n }
    }
  }
  for (const i of order) {
    if (group.length > 0 && parts[i].from >= groupEnd) {
      close()
      group = []
    }
    const taken = new Set(group.filter((j) => meets(i, j)).map((j) => col[j]))
    let c = 0
    while (taken.has(c)) c++
    col[i] = c
    group.push(i)
    groupEnd = Math.max(group.length === 1 ? -1 : groupEnd, ends[i])
  }
  if (group.length > 0) close()
  return out
}

/** One line of a day. `first` and `last`: the item begins or ends here, so its bar is round on that side. */
export interface Slot { item: Item; first: boolean; last: boolean }

/**
 * The lines of each day. An item over several days keeps the same line on all of them; null is a line left empty.
 * One past midnight is listed on the day it starts, as in Google Calendar.
 */
export function lanes(items: Item[], days: DateStr[]): (Slot | null)[][] {
  const out: (Slot | null)[][] = days.map(() => [])
  for (const item of items) {
    const at = days.flatMap((d, i) => ((inLane(item) ? onDay(item, d) : d === item.date) ? [i] : []))
    if (at.length === 0) continue
    let line = 0
    while (at.some((i) => out[i][line])) line++
    for (const i of at) {
      while (out[i].length < line) out[i].push(null)
      out[i][line] = { item, first: days[i] === item.date, last: !inLane(item) || days[i] === itemEnd(item) }
    }
  }
  return out
}
