import { TaskItem, type TaskItemOptions } from '@tiptap/extension-task-item'
import type { EditorState } from '@tiptap/pm/state'
import { TextSelection } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { TITLE_MAX } from '../tasks/taskModel'
import { LinkedTaskItem } from './LinkedTaskItem'

/** Transactions carrying this meta are a Make task conversion: tiny growth, let through the size guard. */
export const MAKE_TASK = 'lockinMakeTask'

export interface LinkedTaskOptions {
  /** Creates the task (not awaited) and returns its id, or null when it cannot be created. */
  createTask: ((title: string) => string | null) | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    linkedTask: {
      /** Turns the line at the selection head into a task item linked to a new task. */
      makeTask: () => ReturnType
    }
  }
}

export function taskTitle(text: string): string {
  return text.trim().slice(0, TITLE_MAX) || 'Untitled task'
}

/** The line at the selection head is a paragraph or heading, not code, and not already a linked task item. */
export function canMakeTask(state: EditorState): boolean {
  const { $head } = state.selection
  const line = $head.parent
  if (!line.isTextblock || line.type.spec.code) return false
  if (line.type.name !== 'paragraph' && line.type.name !== 'heading') return false
  const item = $head.depth > 1 ? $head.node(-1) : null
  if (item?.type.name === 'taskItem' && $head.index(-1) === 0) return item.attrs.taskId == null
  return true
}

/**
 * TaskItem with a `taskId` link (stored as `data-task-id` in HTML). Name stays 'taskItem' so stored
 * notes keep loading. A linked item draws its checkbox from the task (see LinkedTaskItem).
 */
export const LinkedTask = TaskItem.extend<TaskItemOptions & LinkedTaskOptions>({
  addOptions() {
    return { ...this.parent!(), createTask: null }
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      taskId: {
        default: null,
        // A new line from Enter must not point at the same task.
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-task-id'),
        renderHTML: (attrs: Record<string, unknown>) => (attrs.taskId ? { 'data-task-id': attrs.taskId } : {}),
      },
    }
  },

  addNodeView() {
    return ReactNodeViewRenderer(LinkedTaskItem, { as: 'li' })
  },

  addCommands() {
    return {
      makeTask:
        () =>
        ({ state, tr, dispatch, chain }) => {
          if (!canMakeTask(state)) return false
          if (!dispatch) return true
          const create = this.options.createTask
          if (!create) return false
          const title = taskTitle(state.selection.$head.parent.textContent)
          tr.setMeta(MAKE_TASK, true)
          return chain()
            .command(({ tr: t }) => {
              // Only the head line, even for a selection over several lines.
              t.setSelection(TextSelection.create(t.doc, t.selection.head))
              return true
            })
            .command(({ tr: t, commands }) => (t.selection.$head.parent.type.name === 'heading' ? commands.setParagraph() : true))
            .command(({ tr: t, commands }) => {
              // A list line leaves its list first: it becomes its own task list at that position.
              while (t.selection.$head.depth > 1 && t.selection.$head.node(-1).type.name === 'listItem' && t.selection.$head.index(-1) === 0) {
                if (!commands.liftListItem('listItem')) return false
              }
              return true
            })
            .command(({ tr: t, commands }) => {
              const { $head } = t.selection
              if ($head.depth > 1 && $head.node(-1).type.name === 'taskItem' && $head.index(-1) === 0) return true
              return commands.wrapInList('taskList')
            })
            .command(({ tr: t }) => {
              const { $head } = t.selection
              if ($head.depth < 2 || $head.node(-1).type.name !== 'taskItem') return false
              const id = create(title)
              if (id === null) return false
              const pos = $head.before(-1)
              t.setNodeMarkup(pos, undefined, { ...$head.node(-1).attrs, taskId: id, checked: false })
              return true
            })
            .run()
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      'Mod-Shift-t': () => this.editor.commands.makeTask(),
    }
  },
})
