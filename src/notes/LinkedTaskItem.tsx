import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Link } from 'react-router'
import { isOnline } from '../sync/index'
import { toggleDone } from '../tasks/TaskRow'
import { useTasksStore } from '../tasks/tasksStore'

type LinkState = 'none' | 'missing' | 'trashed' | 'open' | 'done'

/**
 * A task item. Linked to a task that is in the store and not trashed: the box shows the task's status.
 * Unlinked or task trashed (R3): a plain box using its own attr. Linked but the task is not in the
 * store: once the store has loaded it was purged, so a plain box; before that (not downloaded yet): shows its own attr, disabled, so a tick is not lost on the wrong record.
 */
export function LinkedTaskItem({ node, editor, updateAttributes }: ReactNodeViewProps) {
  const taskId = (node.attrs.taskId as string | null) ?? null
  // A string, not the task: every snapshot makes new task objects, and only this one's status matters.
  const state = useTasksStore((s): LinkState => {
    if (taskId === null) return 'none'
    const t = s.tasks.find((x) => x.id === taskId)
    // Absent once the store has loaded (a purged task): unlinked. Before that it may just not be downloaded.
    if (!t) return s.loaded && (s.serverSynced || !isOnline()) ? 'none' : 'missing'
    return t.deletedAt !== null ? 'trashed' : t.status
  })
  const fromTask = state === 'open' || state === 'done'
  const checked = fromTask ? state === 'done' : Boolean(node.attrs.checked)

  const toggle = () => {
    if (!editor.isEditable || state === 'missing') return
    const next = !checked
    if (fromTask) {
      const task = useTasksStore.getState().tasks.find((x) => x.id === taskId)
      if (task) toggleDone(task, next)
    }
    // Also stored in the note, so the line keeps a sensible state if the task is later trashed.
    // Skipped when it already matches, so ticking a task done elsewhere does not rewrite the note.
    if (Boolean(node.attrs.checked) !== next) updateAttributes({ checked: next })
  }

  const label = `Task item checkbox for ${node.textContent || 'empty task item'}`
  return (
    <NodeViewWrapper data-type="taskItem" data-checked={checked} className="flex items-start gap-2">
      <label contentEditable={false} suppressContentEditableWarning className="mt-[0.2em] select-none">
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          disabled={state === 'missing'}
          title={state === 'missing' ? 'Task is still syncing' : undefined}
          onMouseDown={(e) => e.preventDefault()}
          onChange={toggle}
        />
      </label>
      <NodeViewContent className={`min-w-0 flex-1 ${checked ? 'text-neutral-500 line-through' : ''}`} />
      {fromTask && (
        <span contentEditable={false} suppressContentEditableWarning className="select-none">
          <Link to={`/tasks/${taskId}`} className="text-xs whitespace-nowrap text-blue-600 hover:underline dark:text-blue-400">
            → Task
          </Link>
        </span>
      )}
    </NodeViewWrapper>
  )
}
