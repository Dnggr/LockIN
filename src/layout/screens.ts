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
 * Loads every screen as soon as the first one has been painted, so opening one later never waits, and works
 * offline or after an update replaced the files on disk. A failure is left to the screen itself, which can retry.
 */
export function preloadAfterPaint(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(() => void preloadScreens().catch(() => {}), 0)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}
