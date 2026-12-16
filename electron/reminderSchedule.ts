/** Pure reminder scheduling helpers for main.ts (no Electron import, so they are unit-tested). */

/** Mirrors ScheduleItem in src/platform.ts. */
export interface ScheduleItem {
  id: string
  at: number
  title: string
  body: string
  route: string
}

export const MISSED_WINDOW_MS = 24 * 3600_000
export const FIRED_KEEP_MS = 7 * 24 * 3600_000
export const CHECK_EVERY_MS = 15_000
const LATE_AFTER_MS = 2 * 60_000

/** Items that are due, at most 24 h late, and not yet fired on this device. */
export function dueNow(items: ScheduleItem[], fired: Record<string, number>, now: number): ScheduleItem[] {
  return items.filter((i) => i.at <= now && now - i.at <= MISSED_WINDOW_MS && !(i.id in fired))
}

export function lateBody(item: ScheduleItem, now: number): string {
  if (now - item.at <= LATE_AFTER_MS) return item.body
  const d = new Date(item.at)
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${item.body} (was due at ${hhmm})`
}

/** Drops fired marks older than 7 days (past the 24 h window, they can never matter again). */
export function pruneFired(fired: Record<string, number>, now: number): Record<string, number> {
  return Object.fromEntries(Object.entries(fired).filter(([, t]) => now - t <= FIRED_KEEP_MS))
}
