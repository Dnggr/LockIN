import { useMemo } from 'react'
import { todayStr } from '../tasks/dates'
import { isOnline } from '../sync/index'
import { useToday } from '../tasks/useToday'
import { useFocusStore } from './focusStore'
import { formatClock, useTimer } from './FocusBar'
import { remainingMs, type TimerState } from './timerModel'
import { useTimerStore } from './timerStore'
import { SoundControls } from './SoundControls'
import { unlockSound } from './sounds'

/** /focus: a free 25/5 Pomodoro, and the state of whatever timer is running. */
export function focusSummary(sessions: { startedAt: number; minutes: number }[], today: string, running = false): string {
  const mine = sessions.filter((s) => todayStr(new Date(s.startedAt)) === today)
  if (mine.length === 0) return running ? 'A session is running.' : 'No focus sessions today.'
  const total = Math.round(mine.reduce((n, s) => n + s.minutes, 0))
  return `Today: ${mine.length} ${mine.length === 1 ? 'session' : 'sessions'} · ${Math.floor(total / 60)} h ${total % 60} min focused`
}

/** The part of the time that has passed, around the clock. */
function Ring({ timer, left }: { timer: TimerState; left: number }) {
  const part = timer.limitMs > 0 ? Math.min(1, Math.max(0, 1 - left / timer.limitMs)) : 1
  const tone = timer.kind === 'break' ? 'text-green-600 dark:text-green-500' : 'text-blue-600 dark:text-blue-500'
  return (
    <div className={`relative flex size-60 items-center justify-center ${tone}`}>
      <span aria-hidden="true" className={`absolute inset-0 rounded-full opacity-0 ${timer.runningSince === null || left <= 0 ? '' : 'fx-breathe'}`} style={{ background: 'radial-gradient(closest-side, transparent 72%, currentColor 80%, transparent)' }} />
      <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute inset-3 -rotate-90" fill="none" strokeWidth="4">
        <circle cx="50" cy="50" r="46" className="stroke-neutral-200 dark:stroke-neutral-800" />
        <circle cx="50" cy="50" r="46" pathLength="1" stroke="currentColor" strokeLinecap="round" strokeDasharray="1 1" strokeDashoffset={1 - part} className="fx-ring" style={part === 0 ? { opacity: 0 } : undefined} />
      </svg>
      <p className="relative font-mono text-4xl tabular-nums text-neutral-900 dark:text-neutral-100">{formatClock(left)}</p>
    </div>
  )
}

export function FocusView() {
  const { timer, now } = useTimer()
  const today = useToday()
  const sessions = useFocusStore((s) => s.sessions)
  const ready = useFocusStore((s) => s.loaded && (s.serverSynced || !isOnline()))
  const running = timer !== null
  const summary = useMemo(() => focusSummary(sessions, today, running), [sessions, today, running])
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold">Focus</h1>
        <p className="mt-1 h-5 text-sm text-neutral-500">{ready ? summary : ""}</p>
      </div>
      {timer === null && (
        <button
          type="button"
          onClick={() => { unlockSound(); useTimerStore.getState().startPomodoro() }}
          className="rounded bg-blue-600 px-4 py-2 text-white hover:bg-blue-500"
        >
          Start Pomodoro
        </button>
      )}
      {timer && (
        <div aria-label="Running timer" className="space-y-1">
          <p className="text-sm text-neutral-500">{timer.kind === 'break' ? 'Break' : timer.title}</p>
          <Ring timer={timer} left={remainingMs(timer, now)} />
          <p className="text-sm text-neutral-500">{timer.runningSince === null ? 'Paused. ' : ''}Controls are in the bar above.</p>
        </div>
      )}
      <SoundControls />
    </div>
  )
}
