import { lazyScreens } from './lazyScreens'

const notes = lazyScreens(() => import('../notes/noteScreens'))
const pages = lazyScreens(() => import('./pageScreens'))

export const NoteView = notes.screen('NoteView')
export const VersionHistoryView = notes.screen('VersionHistoryView')
export const CalendarView = pages.screen('CalendarView')
export const FocusView = pages.screen('FocusView')
export const HealthView = pages.screen('HealthView')
export const MotivationView = pages.screen('MotivationView')
export const TrashView = pages.screen('TrashView')
export const ReviewView = pages.screen('ReviewView')
export const StatsView = pages.screen('StatsView')
export const TasksView = pages.screen('TasksView')
export const TemplatesView = pages.screen('TemplatesView')
export const SettingsView = pages.screen('SettingsView')

/** The editor first: a new note must take typing at once. */
export async function preloadScreens(): Promise<void> {
  await notes.preload()
  await pages.preload()
}

/**
 * Loads every screen once the app has nothing better to do, so opening one later never waits, and works offline
 * or after an update replaced the files on disk. Not on a paint signal: a window started in the tray never paints.
 * A failure is left to the screen itself, which can retry.
 */
export function preloadWhenIdle(): () => void {
  const start = () => void preloadScreens().catch(() => {})
  if (typeof requestIdleCallback !== 'function') {
    const timer = setTimeout(start, 200)
    return () => clearTimeout(timer)
  }
  const idle = requestIdleCallback(start, { timeout: 2000 })
  return () => cancelIdleCallback(idle)
}
