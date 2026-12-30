import type { IconName } from '../ui/icons'

export type Place = [to: string, icon: IconName, label: string]
export const TASKS: Place = ['/tasks', 'tasks', 'Tasks']
export const CALENDAR: Place = ['/calendar', 'calendar', 'Calendar']
export const SETTINGS: Place = ['/settings', 'settings', 'Settings']
export const MORE: Place[] = [
  ['/focus', 'focus', 'Focus'],
  ['/health', 'health', 'Health'],
  ['/motivation', 'motivation', 'Motivation'],
  ['/review', 'review', 'Weekly review'],
  ['/stats', 'stats', 'Stats'],
  ['/templates', 'templates', 'Templates'],
  ['/trash', 'trash', 'Trash'],
]
