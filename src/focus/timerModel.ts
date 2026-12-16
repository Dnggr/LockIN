import type { Task } from '../tasks/taskModel'

export const EXTEND_MS = 10 * 60_000
export const OVERRUN_CAP_MS = 30 * 60_000
export const POMODORO_WORK_MIN = 25
export const POMODORO_BREAK_MIN = 5

export type TimerKind = 'task' | 'work' | 'break'

export interface TimerState {
  kind: TimerKind
  taskId: string | null
  title: string
  startedAt: number
  limitMs: number
  extended: boolean
  runningSince: number | null
  elapsedMs: number
}

export function startTimer(kind: TimerKind, taskId: string | null, title: string, limitMin: number, now: number): TimerState {
  return { kind, taskId, title, startedAt: now, limitMs: limitMin * 60_000, extended: false, runningSince: now, elapsedMs: 0 }
}

export function elapsedMs(s: TimerState, now: number): number {
  return s.elapsedMs + (s.runningSince === null ? 0 : Math.max(0, now - s.runningSince))
}

export function pauseTimer(s: TimerState, now: number): TimerState {
  if (s.runningSince === null) return s
  return { ...s, elapsedMs: elapsedMs(s, now), runningSince: null }
}

export function resumeTimer(s: TimerState, now: number): TimerState {
  return s.runningSince === null ? { ...s, runningSince: now } : s
}

export function extendTimer(s: TimerState): TimerState {
  return s.extended ? s : { ...s, extended: true, limitMs: s.limitMs + EXTEND_MS }
}

export function remainingMs(s: TimerState, now: number): number {
  return s.limitMs - elapsedMs(s, now)
}

export function isUp(s: TimerState, now: number): boolean {
  return remainingMs(s, now) <= 0
}

export function endsAt(s: TimerState): number | null {
  return s.runningSince === null ? null : s.runningSince + remainingMs(s, s.runningSince)
}

// R3: at most 30 min past the (extended) limit counts.
export function recordedMinutes(s: TimerState, now: number): number {
  return Math.round(Math.min(elapsedMs(s, now), s.limitMs + OVERRUN_CAP_MS) / 60_000)
}

export function timerLimitMin(t: Pick<Task, 'limitMin' | 'estimateMin'>): number {
  return t.limitMin ?? t.estimateMin ?? 25
}
