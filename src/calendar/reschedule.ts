import type { DateStr } from '../tasks/dates'
import type { TaskInput } from '../tasks/tasksRepo'
import type { Task } from '../tasks/taskModel'

/** R4: a drop moves the target if there is one, else the deadline; a target past the deadline pulls it along. */
export function rescheduleTo(t: Pick<Task, 'deadline' | 'targetDate'>, day: DateStr): Partial<TaskInput> {
  if (t.targetDate === null) return { deadline: day }
  if (t.deadline !== null && day > t.deadline) return { targetDate: day, deadline: day }
  return { targetDate: day }
}
