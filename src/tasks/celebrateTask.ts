import { celebrate } from '../ui/celebrate'
import { todayStr } from './dates'
import { bucket, nextOccurrence, taskDay, type Task } from './taskModel'

/** Before `task` is marked done: confetti when nothing is left for today after it, else a small burst at `at`. */
export function celebrateTask(task: Task, all: Task[], at: Element | null): void {
  const today = todayStr()
  const { today: list } = bucket(all, today)
  // A late repeating task can leave its next one for today.
  const next = nextOccurrence(task, today)
  const last = list.length === 1 && list[0].id === task.id && !(next && (taskDay(next.data) ?? '9999') <= today)
  celebrate(last ? 'big' : 'small', at)
}
