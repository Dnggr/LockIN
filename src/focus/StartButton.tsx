import type { Task } from '../tasks/taskModel'
import { unlockSound } from './sounds'
import { useTimerStore } from './timerStore'

export const startButton =
  'shrink-0 rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 disabled:opacity-50 disabled:hover:bg-transparent dark:border-neutral-700 dark:hover:bg-neutral-800'

/** Starts a task timer. R5: one timer at a time, so it reads "Timer running" while any exists. */
export function StartButton({ task }: { task: Task }) {
  const running = useTimerStore((s) => s.timer !== null)
  const paused = useTimerStore((s) => s.timer !== null && s.timer.runningSince === null)
  if (task.status === 'done') return null
  return (
    <button type="button" disabled={running} onClick={() => { unlockSound(); useTimerStore.getState().startTask(task) }} className={startButton}>
      {running ? (paused ? 'Timer paused' : 'Timer running') : 'Start'}
    </button>
  )
}
