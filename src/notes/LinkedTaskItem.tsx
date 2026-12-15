import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Link } from 'react-router'
import { toggleDone } from '../tasks/TaskRow'
import { useTasksStore } from '../tasks/tasksStore'

type LinkState = 'none' | 'missing' | 'trashed' | 'open' | 'done'

/**
 * A task item. Linked to a task that is in the store and not trashed: the box shows the task's status.
 * Otherwise (unlinked, task trashed, missing or not downloaded yet) it is a plain box using its own attr.
 */
export function LinkedTaskItem({ node, editor, updateAttributes }: ReactNodeViewProps) {
  const taskId = (node.attrs.taskId as string | null) ?? null
  // A string, not the task: every snapshot makes new task objects, and only this one's status matters.
  const state = useTasksStore((s): LinkState => {
    if (taskId === null) return 'none'
    const t = s.tasks.find((x) => x.id === taskId)
    if (!t) return 'missing'
    return t.deletedAt !== null ? 'trashed' : t.status
  })
  const fromTask = state === 'open' || state === 'done'
  const checked = fromTask ? state === 'done' : Boolean(node.attrs.checked)

  const toggle = () => {
    if (!editor.isEditable) return
    const next = !checked
    if (fromTask) {
      const task = useTasksStore.getState().tasks.find((x) => x.id === taskId)
      if (task) toggleDone(task, next)
    }
    // Also stored in the note, so the line keeps a sensible state if the task is later trashed.
    updateAttributes({ checked: next })
  }

  const label = `Task item checkbox for ${node.textContent || 'empty task item'}`
  return (
    <NodeViewWrapper data-type="taskItem" data-checked={checked} className="flex items-start gap-2">
      <label contentEditable={false} suppressContentEditableWarning className="mt-[0.2em] select-none">
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          onMouseDown={(e) => e.preventDefault()}
          onChange={toggle}
        />
      </label>
      <NodeViewContent className={`min-w-0 flex-1 ${checked ? 'text-neutral-500 line-through' : ''}`} />
      {taskId !== null && state !== 'trashed' && (
        <span contentEditable={false} suppressContentEditableWarning className="select-none">
          <Link to={`/tasks/${taskId}`} className="text-xs whitespace-nowrap text-blue-600 hover:underline dark:text-blue-400">
            → Task
          </Link>
        </span>
      )}
    </NodeViewWrapper>
  )
}
