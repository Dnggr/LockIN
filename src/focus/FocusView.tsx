import { formatClock, useTimer } from './FocusBar'
import { remainingMs } from './timerModel'
import { useTimerStore } from './timerStore'

/** /focus: a free 25/5 Pomodoro, and the state of whatever timer is running. */
export function FocusView() {
  const { timer, now } = useTimer()
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <h1 className="text-2xl font-bold">Focus</h1>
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
