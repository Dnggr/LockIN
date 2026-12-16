import { useMemo } from 'react'
import { todayStr } from '../tasks/dates'
import { isOnline } from '../sync/index'
import { useToday } from '../tasks/useToday'
import { useFocusStore } from './focusStore'
import { formatClock, useTimer } from './FocusBar'
import { remainingMs } from './timerModel'
import { useTimerStore } from './timerStore'

/** /focus: a free 25/5 Pomodoro, and the state of whatever timer is running. */
export function focusSummary(sessions: { startedAt: number; minutes: number }[], today: string): string {
  const mine = sessions.filter((s) => todayStr(new Date(s.startedAt)) === today)
  if (mine.length === 0) return 'No focus sessions today.'
  const total = Math.round(mine.reduce((n, s) => n + s.minutes, 0))
  return `Today: ${mine.length} ${mine.length === 1 ? 'session' : 'sessions'} · ${Math.floor(total / 60)} h ${total % 60} min focused`
}

export function FocusView() {
  const { timer, now } = useTimer()
  const today = useToday()
  const sessions = useFocusStore((s) => s.sessions)
  const ready = useFocusStore((s) => s.loaded && (s.serverSynced || !isOnline()))
  const summary = useMemo(() => focusSummary(sessions, today), [sessions, today])
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold">Focus</h1>
        <p className="mt-1 h-5 text-sm text-neutral-500">{ready ? summary : ""}</p>
      </div>
      <button
        type="button"
        disabled={timer !== null}
        onClick={() => useTimerStore.getState().startPomodoro()}
        className="rounded bg-blue-600 px-4 py-2 text-white hover:bg-blue-500 disabled:opacity-50 disabled:hover:bg-blue-600"
      >
        {timer !== null ? 'Timer running' : 'Start Pomodoro'}
      </button>
      {timer && (
        <div aria-label="Running timer" className="space-y-1">
          <p className="text-sm text-neutral-500">{timer.kind === 'break' ? 'Break' : timer.title}</p>
          <p className="font-mono text-5xl tabular-nums">{formatClock(remainingMs(timer, now))}</p>
        </div>
      )}
    </div>
  )
}
