import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import { TaskList } from '@tiptap/extension-task-list'
import type { AnyExtension } from '@tiptap/core'
import { LinkedTask, type LinkedTaskOptions } from './linkedTask'
import { NoteLink, type NoteLinkOptions } from './noteLink'

export interface NoteExtensionOptions {
  createTask: LinkedTaskOptions['createTask']
  link?: Partial<NoteLinkOptions>
  placeholder?: string
}

/**
 * Every node a note can hold. One list, used by the editor, the version preview and any code that
 * needs the schema, so a stored node is never unknown in one place.
 */
export function noteExtensions({ createTask, link, placeholder }: NoteExtensionOptions): AnyExtension[] {
  return [
    StarterKit.configure({ link: { openOnClick: false } }),
    TaskList,
    ...(placeholder ? [Placeholder.configure({ placeholder })] : []),
    LinkedTask.configure({ nested: true, createTask }),
    NoteLink.configure(link ?? {}),
  ]
}
