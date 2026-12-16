import { useTimerStore } from '../focus/timerStore'
import { useTasksStore } from '../tasks/tasksStore'
import { reminderItems } from './reminderItems'

/**
 * Electron only: pushes the reminder list to main whenever it changes (main schedules and shows the
 * notifications, R7), and follows notification clicks to their route. Returns the stop function.
 */
export function startReminderSync(): () => void {
  const bridge = window.lockin
  if (!bridge) return () => {}
  let last = ''
  const push = (): void => {
    const items = reminderItems(useTasksStore.getState().tasks, useTimerStore.getState().timer)
    const json = JSON.stringify(items)
    if (json === last) return
    last = json
    bridge.setReminders(items)
  }
  // HashRouter follows hash changes, so this navigates inside the app.
  bridge.onOpenRoute((route) => {
    window.location.hash = `#${route}`
  })
  const stops = [useTasksStore.subscribe(push), useTimerStore.subscribe(push)]
  push()
  return () => {
    stops.forEach((stop) => stop())
    bridge.setReminders([])
  }
}
