import { create } from 'zustand'
import type { Task } from '../tasks/taskModel'
import { celebrateTask } from '../tasks/celebrateTask'
import { setTaskDone } from '../tasks/tasksRepo'
import { useTasksStore } from '../tasks/tasksStore'
import { celebrate } from '../ui/celebrate'
import { recordSession } from './focusRepo'
import {
  endsAt,
  extendTimer,
  isUp,
  pauseTimer,
  POMODORO_BREAK_MIN,
  POMODORO_WORK_MIN,
  recordedMinutes,
  resumeTimer,
  startTimer,
  timerLimitMin,
  type TimerState,
} from './timerModel'

/** Hidden tabs tick about once a minute, so an end up to 90 s old still counts as fresh. */
const STALE_MS = 90_000

export const TIMER_KEY = 'lockin.timer'

export interface TimerStore {
  timer: TimerState | null
  /** Refreshed every 1 s while a timer exists (for rendering). */
  now: number
  /** Bumped once each time a period ends by the clock (not by Stop or Finish); the end chime listens. */
  endSeq: number
  startTask(task: Task): void
  startPomodoro(): void
  pause(): void
  resume(): void
  extend(): void
  finish(action: 'done' | 'stop' | 'split'): { splitFrom: Task } | null
  tick(now: number): void
}

function load(storage: Storage): TimerState | null {
  try {
    const raw = storage.getItem(TIMER_KEY)
    if (!raw) return null
    const t = JSON.parse(raw) as TimerState
    const ok = (t.kind === 'task' || t.kind === 'work' || t.kind === 'break') &&
      [t.startedAt, t.limitMs, t.elapsedMs].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      (t.runningSince === null || typeof t.runningSince === 'number')
    return ok ? t : null
  } catch {
    return null
  }
}

export function createTimerStore(storage: Storage) {
  let chimedTask: string | null = null
  const store = create<TimerStore>()((set, get) => {
    const put = (timer: TimerState | null) => {
      try {
        if (timer) storage.setItem(TIMER_KEY, JSON.stringify(timer))
        else storage.removeItem(TIMER_KEY)
      } catch (err) {
        console.error('Saving the timer failed', err)
      }
      set({ timer })
    }
    const record = (t: TimerState, endedAt: number, minutes: number) => {
      recordSession(useTasksStore.getState().ctx(), { taskId: t.taskId, startedAt: t.startedAt, endedAt, minutes })
    }

    return {
      timer: load(storage),
      now: Date.now(),
      endSeq: 0,

      startTask(task) {
        if (get().timer) return
        const now = Date.now()
        put(startTimer('task', task.id, task.title, timerLimitMin(task), now))
        set({ now })
      },

      startPomodoro() {
        if (get().timer) return
        const now = Date.now()
        put(startTimer('work', null, 'Focus', POMODORO_WORK_MIN, now))
        set({ now })
      },

      pause() {
        const t = get().timer
        if (t) put(pauseTimer(t, Date.now()))
      },
      resume() {
        const t = get().timer
        if (t) put(resumeTimer(t, Date.now()))
      },
      extend() {
        const t = get().timer
        if (t) put(extendTimer(t))
      },

      finish(action) {
        const t = get().timer
        if (!t) return null
        const now = Date.now()
        put(null)
        if (t.kind === 'break') return null
        record(t, now, recordedMinutes(t, now))
        if (t.kind === 'work' || action === 'stop') return null
        const state = useTasksStore.getState()
        const task = state.tasks.find((x) => x.id === t.taskId)
        if (!task) return null
        // Ticked done or trashed meanwhile (e.g. on another device): never mark it again, which would
        // also create a repeating task's next occurrence a second time.
        if (task.status === 'open' && task.deletedAt === null) {
          if (action === 'done') celebrateTask(task, state.tasks, document.activeElement)
          setTaskDone(state.ctx(), task, true, new Set(state.tasks.map((x) => x.id)))
        }
        return action === 'split' ? { splitFrom: task } : null
      },

      tick(now) {
        set({ now })
        let t = get().timer
        // A period that ends fresh (not found already over after a reload or a long sleep) is announced once.
        const ended = (m: TimerState) => {
          if (now - (endsAt(m) ?? now) >= STALE_MS) return
          set({ endSeq: get().endSeq + 1 })
          // A whole Pomodoro. The end chime sounds already.
          if (m.kind === 'work') celebrate('big', null, true)
        }
        if (t && t.kind === 'task' && t.runningSince !== null && isUp(t, now)) {
          const key = `${t.startedAt}:${t.limitMs}`
          if (key !== chimedTask) {
            chimedTask = key
            ended(t)
          }
        }
        if (!t || t.kind === 'task') return
        // Signed out (login screen): a session cannot be written yet, so wait.
        if (useTasksStore.getState().uid === null) return
        let changed = false
        // A long gap (sleep) may cover the work block and the break: walk both in one tick.
        if (t.kind === 'work' && isUp(t, now)) {
          const end = endsAt(t) ?? now
          ended(t)
          record(t, end, recordedMinutes(t, end))
          t = startTimer('break', null, 'Break', POMODORO_BREAK_MIN, end)
          changed = true
        }
        if (t.kind === 'break' && isUp(t, now)) {
          ended(t)
          t = null
          changed = true
        }
        if (changed) put(t)
      },
    }
  })

  let interval: ReturnType<typeof setInterval> | null = null
  const sync = () => {
    const has = store.getState().timer !== null
    if (has && interval === null) interval = setInterval(() => store.getState().tick(Date.now()), 1000)
    else if (!has && interval !== null) {
      clearInterval(interval)
      interval = null
    }
  }
  store.subscribe(sync)
  sync()
  return store
}

export const useTimerStore = createTimerStore(localStorage)

/**
 * The task was ticked done or trashed while its timer runs (F2b): end the timer as Stop does, so the
 * time is recorded and the task is not marked done a second time.
 */
export function endTimerFor(taskId: string): void {
  const t = useTimerStore.getState().timer
  if (t?.kind === 'task' && t.taskId === taskId) useTimerStore.getState().finish('stop')
}
