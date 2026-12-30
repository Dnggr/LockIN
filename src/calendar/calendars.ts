import type { ColorId } from './colors'

export interface Calendar {
  id: string
  name: string
  color: ColorId
  order: number
  /** Not drawn. Its events stay, and still remind. */
  hidden: boolean
  removed: boolean
}

/** The tasks, as a calendar that can be hidden and recolored but not renamed or deleted. */
export const TASKS_ID = 'tasks'

/** There from the start. They have no document until changed, so two devices never make two of them. */
export const BUILT_IN: readonly Calendar[] = [
  { id: 'personal', name: 'Personal', color: 'peacock', order: 0, hidden: false, removed: false },
  { id: 'school', name: 'School', color: 'basil', order: 1, hidden: false, removed: false },
  { id: 'work', name: 'Work', color: 'tangerine', order: 2, hidden: false, removed: false },
  { id: TASKS_ID, name: 'Tasks', color: 'blueberry', order: -1, hidden: false, removed: false },
]

/** The built-in ones as changed, then the user's own, in order. */
export function mergeCalendars(docs: (Partial<Calendar> & { id: string })[]): Calendar[] {
  const byId = new Map<string, Calendar>(BUILT_IN.map((c) => [c.id, c]))
  for (const d of docs) byId.set(d.id, { name: 'Calendar', color: 'graphite', order: 1000, hidden: false, removed: false, ...byId.get(d.id), ...d })
  return [...byId.values()].filter((c) => !c.removed || c.id === TASKS_ID).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
}

/** Where an event is shown: its own calendar, or the first one when that is gone. */
export function calendarOf(calendars: Calendar[], id: string): Calendar {
  const own = calendars.filter((c) => c.id !== TASKS_ID)
  return own.find((c) => c.id === id) ?? own[0] ?? BUILT_IN[0]
}
