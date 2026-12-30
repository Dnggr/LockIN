import { App } from '@capacitor/app'
import { LocalNotifications, type LocalNotificationSchema, type PendingLocalNotificationSchema } from '@capacitor/local-notifications'
import { useEventsStore } from '../calendar/eventsStore'
import { useTimerStore } from '../focus/timerStore'
import type { ScheduleItem } from '../platform'
import { useTasksStore } from '../tasks/tasksStore'
import { reminderItems } from './reminderItems'

/**
 * Android reminders. The OS holds the alarms, so they fire with LockIN closed and after a restart of the
 * phone; this keeps those alarms equal to the current list whenever it changes while the app is open.
 */

const CHANNEL = 'reminders'
/** Android allows 500 alarms per app. The soonest ones are enough: the list is refreshed each time the app runs. */
export const MAX_SCHEDULED = 200

/** A stable positive 32-bit id (FNV-1a), which is what Android wants. */
export function notificationId(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return (h & 0x7fffffff) || 1
}

/** The alarms to have: still in the future, soonest first. */
export function upcoming(items: ScheduleItem[], now: number): ScheduleItem[] {
  return items.filter((i) => i.at > now).sort((a, b) => a.at - b.at).slice(0, MAX_SCHEDULED)
}

export interface Plan { cancel: number[]; schedule: ScheduleItem[] }

/**
 * What differs between the pending alarms and the wanted ones. The time is part of an item's id, so a moved
 * reminder is a new alarm. An alarm already due stays: Android may be about to show it. `rearm` sets every wanted
 * alarm again.
 */
export function plan(pending: PendingLocalNotificationSchema[], wanted: ScheduleItem[], items: ScheduleItem[], now: number, rearm: boolean): Plan {
  const have = new Map(pending.map((p) => [p.id, p]))
  const keep = new Set([...wanted, ...items.filter((i) => i.at <= now)].map((i) => notificationId(i.id)))
  return {
    cancel: pending.filter((p) => !keep.has(p.id)).map((p) => p.id),
    schedule: wanted.filter((i) => {
      const p = have.get(notificationId(i.id))
      return rearm || !p || p.title !== i.title || p.body !== i.body
    }),
  }
}

let channelReady: Promise<void> | null = null
function ensureChannel(): Promise<void> {
  // High importance: a reminder shows on top of the screen, not only in the shade.
  channelReady ??= LocalNotifications.createChannel({ id: CHANNEL, name: 'Reminders', description: 'Task and event reminders and the focus timer', importance: 4, visibility: 1, vibration: true })
    .catch((err: unknown) => { channelReady = null; throw err })
  return channelReady
}

/** False when notifications are off. Asks at most once per run: asking is only useful while Android would show the question. */
let asked = false
async function allowed(): Promise<boolean> {
  let { display } = await LocalNotifications.checkPermissions()
  if (display !== 'granted' && display !== 'denied' && !asked) {
    asked = true
    display = (await LocalNotifications.requestPermissions()).display
  }
  return display === 'granted'
}

/** With exact alarms not allowed, asking for one makes the plugin open a system settings page on every call. */
async function exactAllowed(): Promise<boolean> {
  return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted'
}

const toNotification = (i: ScheduleItem, exact: boolean): LocalNotificationSchema => ({
  id: notificationId(i.id),
  title: i.title,
  body: i.body,
  channelId: CHANNEL,
  isExactNotification: exact,
  schedule: { at: new Date(i.at), allowWhileIdle: true },
  extra: { route: i.route },
})

// Force stop, or taking away the exact alarm permission, drops the alarms but not the plugin's own list of them,
// so that list is not trusted until every alarm has been set once in this run.
let rearm = true

async function apply(items: ScheduleItem[]): Promise<void> {
  const now = Date.now()
  const { notifications } = await LocalNotifications.getPending()
  const { cancel, schedule } = plan(notifications, upcoming(items, now), items, now, rearm)
  if (cancel.length > 0) await LocalNotifications.cancel({ notifications: cancel.map((id) => ({ id })) })
  if (schedule.length === 0 || !(await allowed())) return
  await ensureChannel()
  const exact = await exactAllowed()
  await LocalNotifications.schedule({ notifications: schedule.map((i) => toNotification(i, exact)) })
  rearm = false
}

// One change at a time, and only the newest list waits: two overlapping runs would read the same pending alarms.
let queued: ScheduleItem[] | null = null
let running: Promise<void> | null = null
function sync(items: ScheduleItem[]): Promise<void> {
  queued = items
  running ??= (async () => {
    while (queued) {
      const next = queued
      queued = null
      await apply(next).catch((err: unknown) => console.error('Scheduling reminders failed', err))
    }
    running = null
  })()
  return running
}

/** Removes every alarm: nobody is signed in on this phone. */
export const clearAndroidReminders = (): Promise<void> => sync([])

export function startAndroidReminders(): () => void {
  let last: string | null = null
  const push = (): void => {
    const { tasks, loaded } = useTasksStore.getState()
    const calendar = useEventsStore.getState()
    // Before both are read from the device the list is short, which would cancel the alarms that are missing in it.
    if (!loaded || !calendar.loaded) return
    const items = reminderItems(tasks, useTimerStore.getState().timer, calendar.events)
    const json = JSON.stringify(items)
    if (json === last) return
    last = json
    void sync(items)
  }
  // Kept by the plugin until a listener exists, so a tap that started the app still opens its task.
  const tap = LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const route: unknown = notification.extra?.route
    if (typeof route === 'string' && route.startsWith('/')) window.location.hash = `#${route}`
  })
  const stops = [useTasksStore.subscribe(push), useTimerStore.subscribe(push), useEventsStore.subscribe(push)]
  push()
  // Back from Android settings: notifications or exact alarms may have been switched on or off there.
  const resume = App.addListener('resume', () => {
    last = null
    rearm = true
    push()
  })
  return () => {
    stops.forEach((stop) => stop())
    void tap.then((l) => l.remove())
    void resume.then((l) => l.remove())
  }
}

/** Settings → Test reminder. Resolves to what to tell the user. */
export async function testAndroidReminder(): Promise<string> {
  try {
    asked = false
    if (!(await allowed())) return 'Notifications are off. Turn them on for LockIN in Android settings.'
    await ensureChannel()
    // Through an alarm, like a real reminder, so this also works with the app closed.
    const item = { id: 'test', at: Date.now() + 5000, title: 'LockIN', body: 'Reminders are working.', route: '/settings' }
    await LocalNotifications.schedule({ notifications: [toNotification(item, await exactAllowed())] })
    return 'A test reminder shows in about 5 seconds.'
  } catch (err) {
    console.error('Test reminder failed', err)
    return 'The test reminder could not be scheduled.'
  }
}
