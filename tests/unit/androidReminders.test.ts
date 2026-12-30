import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => {
  const s = {
    pending: new Map<number, Record<string, unknown>>(),
    display: 'granted', answer: 'granted', exact: 'granted', settingsPageOpened: 0,
    listeners: {} as Record<string, (e: unknown) => void>,
  }
  const listen = async (name: string, cb: (e: unknown) => void) => { s.listeners[name] = cb; return { remove: async () => { delete s.listeners[name] } } }
  return {
    s,
    App: { addListener: vi.fn(listen) },
    LocalNotifications: {
      addListener: vi.fn(listen),
      createChannel: vi.fn(async () => {}),
      checkPermissions: vi.fn(async () => ({ display: s.display })),
      requestPermissions: vi.fn(async () => { s.display = s.answer; return { display: s.display } }),
      checkExactNotificationSetting: vi.fn(async () => ({ exact_alarm: s.exact })),
      getPending: vi.fn(async () => ({ notifications: [...s.pending.values()] })),
      cancel: vi.fn(async ({ notifications }: { notifications: { id: number }[] }) => { for (const n of notifications) s.pending.delete(n.id) }),
      schedule: vi.fn(async ({ notifications }: { notifications: { id: number; isExactNotification: boolean }[] }) => {
        for (const n of notifications) {
          if (n.isExactNotification && s.exact !== 'granted') s.settingsPageOpened++
          s.pending.set(n.id, n)
        }
      }),
    },
  }
})
vi.mock('@capacitor/app', () => ({ App: fake.App }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: fake.LocalNotifications }))
vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ isOnline: () => true, syncTracker: { run: vi.fn(), notifyPending: vi.fn() } }))

const NOW = new Date(2026, 11, 22, 9, 0).getTime()
const HOUR = 3_600_000
const task = (id: string, reminderAt: number | null, o = {}) => ({
  id, title: `Task ${id}`, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null, actualMin: null,
  status: 'open', reminderAt, repeat: 'none', pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...o,
})

let mod: typeof import('../../src/reminders/androidReminders')
let tasks: typeof import('../../src/tasks/tasksStore').useTasksStore
let events: typeof import('../../src/calendar/eventsStore').useEventsStore
let timer: typeof import('../../src/focus/timerStore').useTimerStore
let stop: (() => void) | null = null
const setTasks = (...list: unknown[]) => tasks.setState({ tasks: list as never, loaded: true })
const settle = () => vi.advanceTimersByTimeAsync(0)
const titles = () => [...fake.s.pending.values()].map((n) => n.title).sort()

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW })
  vi.resetModules() // a fresh run of the app each time
  vi.clearAllMocks()
  localStorage.clear()
  Object.assign(fake.s, { pending: new Map(), display: 'granted', answer: 'granted', exact: 'granted', settingsPageOpened: 0, listeners: {} })
  mod = await import('../../src/reminders/androidReminders')
  tasks = (await import('../../src/tasks/tasksStore')).useTasksStore
  events = (await import('../../src/calendar/eventsStore')).useEventsStore
  events.setState({ loaded: true })
  timer = (await import('../../src/focus/timerStore')).useTimerStore
})
afterEach(() => { stop?.(); stop = null; vi.useRealTimers() })

describe('Android reminders', () => {
  it('sets an alarm per future reminder, with the route to open', async () => {
    setTasks(task('a', NOW + HOUR), task('past', NOW - HOUR), task('none', null), task('done', NOW + HOUR, { status: 'done' }))
    stop = mod.startAndroidReminders()
    await settle()
    expect(titles()).toEqual(['Task a'])
    expect([...fake.s.pending.values()][0]).toMatchObject({ schedule: { at: new Date(NOW + HOUR), allowWhileIdle: true }, extra: { route: '/tasks/a' }, channelId: 'reminders', isExactNotification: true })
  })

  it('leaves the alarms alone until the tasks are loaded', async () => {
    fake.s.pending.set(7, { id: 7, title: 'x', body: 'Reminder' })
    stop = mod.startAndroidReminders()
    await settle()
    expect(fake.LocalNotifications.cancel).not.toHaveBeenCalled()
    expect(fake.s.pending.size).toBe(1)
  })

  it('moving, finishing and renaming a task replace, remove and update its alarm', async () => {
    setTasks(task('a', NOW + HOUR), task('b', NOW + HOUR))
    stop = mod.startAndroidReminders()
    await settle()
    setTasks(task('a', NOW + 2 * HOUR), task('b', NOW + HOUR, { title: 'New name' }))
    await settle()
    expect(titles()).toEqual(['New name', 'Task a'])
    expect([...fake.s.pending.values()].find((n) => n.title === 'Task a')).toMatchObject({ schedule: { at: new Date(NOW + 2 * HOUR) } })
    setTasks(task('a', NOW + 2 * HOUR, { status: 'done' }), task('b', NOW + HOUR, { deletedAt: 1 }))
    await settle()
    expect(fake.s.pending.size).toBe(0)
  })

  it('quick changes in a row end on the newest list', async () => {
    setTasks(task('a', NOW + HOUR))
    stop = mod.startAndroidReminders()
    setTasks(task('b', NOW + HOUR))
    setTasks(task('c', NOW + HOUR))
    await settle()
    expect(titles()).toEqual(['Task c'])
  })

  it('an alarm that just came due is not cancelled by the next change', async () => {
    setTasks(task('a', NOW + HOUR))
    stop = mod.startAndroidReminders()
    await settle()
    vi.setSystemTime(NOW + HOUR + 500)
    setTasks(task('a', NOW + HOUR), task('b', NOW + 3 * HOUR))
    await settle()
    expect(titles()).toEqual(['Task a', 'Task b'])
  })

  it('sets every alarm again on the first run, because a force stop drops them silently', async () => {
    setTasks(task('a', NOW + HOUR))
    const id = mod.notificationId(`task:a@${NOW + HOUR}`)
    fake.s.pending.set(id, { id, title: 'Task a', body: 'Reminder' })
    stop = mod.startAndroidReminders()
    await settle()
    expect(fake.LocalNotifications.schedule).toHaveBeenCalledTimes(1)
    setTasks(task('a', NOW + HOUR), task('b', NOW + HOUR))
    await settle()
    const second = fake.LocalNotifications.schedule.mock.calls[1][0].notifications as unknown as { title: string }[]
    expect(second.map((n) => n.title)).toEqual(['Task b'])
  })

  it('never opens the exact alarm settings page: it uses a normal alarm instead', async () => {
    fake.s.exact = 'denied'
    setTasks(task('a', NOW + HOUR))
    stop = mod.startAndroidReminders()
    await settle()
    expect(titles()).toEqual(['Task a'])
    expect(fake.s.settingsPageOpened).toBe(0)
  })

  it('asks for permission once, only when there is a reminder, and picks it up when granted in settings', async () => {
    Object.assign(fake.s, { display: 'prompt', answer: 'prompt-with-rationale' })
    setTasks(task('none', null))
    stop = mod.startAndroidReminders()
    await settle()
    expect(fake.LocalNotifications.requestPermissions).not.toHaveBeenCalled()
    setTasks(task('a', NOW + HOUR))
    await settle()
    setTasks(task('a', NOW + HOUR), task('b', NOW + HOUR))
    await settle()
    expect(fake.LocalNotifications.requestPermissions).toHaveBeenCalledTimes(1)
    expect(fake.s.pending.size).toBe(0)
    fake.s.display = 'granted'
    fake.s.listeners.resume({})
    await settle()
    expect(titles()).toEqual(['Task a', 'Task b'])
  })

  it('the focus timer has an alarm while it runs and none while paused', async () => {
    setTasks()
    stop = mod.startAndroidReminders()
    timer.getState().startTask(task('a', null, { limitMin: 25 }) as never)
    await settle()
    expect(titles()).toEqual(["Time's up."])
    timer.getState().pause()
    await settle()
    expect(fake.s.pending.size).toBe(0)
  })

  it('tapping a notification opens its route, and only an app route', async () => {
    stop = mod.startAndroidReminders()
    await settle()
    fake.s.listeners.localNotificationActionPerformed({ notification: { extra: { route: '/tasks/a' } } })
    expect(window.location.hash).toBe('#/tasks/a')
    fake.s.listeners.localNotificationActionPerformed({ notification: { extra: { route: 'https://evil.example' } } })
    fake.s.listeners.localNotificationActionPerformed({ notification: {} })
    expect(window.location.hash).toBe('#/tasks/a')
  })

  it('a failed schedule is retried with the next change', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.LocalNotifications.schedule.mockRejectedValueOnce(new Error('boom'))
    setTasks(task('a', NOW + HOUR))
    stop = mod.startAndroidReminders()
    await settle()
    setTasks(task('a', NOW + HOUR), task('b', NOW + HOUR))
    await settle()
    expect(titles()).toEqual(['Task a', 'Task b'])
  })

  it('signed out: every alarm goes', async () => {
    setTasks(task('a', NOW + HOUR))
    stop = mod.startAndroidReminders()
    await settle()
    stop()
    stop = null
    await mod.clearAndroidReminders()
    expect(fake.s.pending.size).toBe(0)
  })

  it('keeps the soonest alarms when there are too many', () => {
    const items = Array.from({ length: 300 }, (_, i) => ({ id: `t${i}`, at: NOW + (300 - i) * 1000, title: '', body: '', route: '/' }))
    const u = mod.upcoming(items, NOW)
    expect(u).toHaveLength(mod.MAX_SCHEDULED)
    expect(u[0].at).toBe(NOW + 1000)
  })

  it('Test reminder says what happened', async () => {
    expect(await mod.testAndroidReminder()).toBe('A test reminder shows in about 5 seconds.')
    Object.assign(fake.s, { display: 'denied' })
    expect(await mod.testAndroidReminder()).toMatch(/Notifications are off/)
  })
})
