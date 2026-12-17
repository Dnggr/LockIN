import type { DateStr } from '../tasks/dates'
import type { TaskInput } from '../tasks/tasksRepo'
import { reminderAfterMove, taskDay, type Task } from '../tasks/taskModel'

/**
 * R4: a drop moves the target if there is one, else the deadline; a target past the deadline pulls it along.
 * The reminder moves by the same days, keeping its clock time (Q-4).
 */
export function rescheduleTo(t: Pick<Task, 'deadline' | 'targetDate' | 'reminderAt'>, day: DateStr): Partial<TaskInput> {
  const patch: Partial<TaskInput> =
    t.targetDate === null ? { deadline: day }
    : t.deadline !== null && day > t.deadline ? { targetDate: day, deadline: day }
    : { targetDate: day }
  const reminderAt = reminderAfterMove(t.reminderAt, taskDay(t), day)
  return reminderAt === t.reminderAt ? patch : { ...patch, reminderAt }
}
