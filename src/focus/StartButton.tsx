import type { Task } from '../tasks/taskModel'
import { unlockSound } from './sounds'
import { useTimerStore } from './timerStore'

export const startButton =
  'shrink-0 rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 disabled:opacity-50 disabled:hover:bg-transparent dark:border-neutral-700 dark:hover:bg-neutral-800'

/**
 * Starts a task timer. R5: one timer at a time. Only the row whose task is being timed reads
 * "Timer running" (or "Timer paused" while paused). Every other row reads "Start", disabled, while
 * any timer exists (another task's, or a Pomodoro's), with a title saying why.
 */
export function StartButton({ task }: { task: Task }) {
  const isTimed = useTimerStore((s) => s.timer !== null && s.timer.taskId === task.id)
  const otherRunning = useTimerStore((s) => s.timer !== null && s.timer.taskId !== task.id)
  const paused = useTimerStore((s) => s.timer !== null && s.timer.runningSince === null)
  if (task.status === 'done') return null
  if (isTimed) {
    return (
      <button type="button" disabled className={startButton}>
        {paused ? 'Timer paused' : 'Timer running'}
      </button>
    )
  }
  return (
    <button
      type="button"
      disabled={otherRunning}
      title={otherRunning ? 'Another timer is running' : undefined}
      onClick={() => { unlockSound(); useTimerStore.getState().startTask(task) }}
      className={startButton}
    >
      Start
    </button>
  )
}
