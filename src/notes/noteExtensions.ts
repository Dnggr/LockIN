import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { TaskList } from '@tiptap/extension-task-list'
import { getSchema, type AnyExtension } from '@tiptap/core'
import { LinkedTask, type LinkedTaskOptions } from './linkedTask'
import { usePagesStore } from './pagesStore'
import { NoteImage } from './noteImage'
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
    NoteImage,
    // In a box of its own that scrolls sideways: a wide table must not widen the page on a phone.
    TableKit.configure({ table: { resizable: false, renderWrapper: true } }),
    ...(placeholder ? [Placeholder.configure({ placeholder })] : []),
    LinkedTask.configure({ nested: true, createTask }),
    NoteLink.configure({ getPages: () => usePagesStore.getState().pages, ...link }),
  ]
}

export const NEWER_NOTE_NOTICE = 'This note uses a feature from a newer LockIN. Update LockIN to edit it.'

let schema: ReturnType<typeof getSchema> | null = null

/**
 * True when stored content holds a node or mark this version does not know (written by a newer
 * LockIN). The editor would drop it silently and the next save would erase it, so such a note is
 * shown read-only and never saved.
 */
export function hasUnknownContent(content: string): boolean {
  if (content === '') return false
  schema ??= getSchema(noteExtensions({ createTask: () => null }))
  let json: unknown
  try {
    json = JSON.parse(content)
  } catch {
    return false // not JSON at all: readable as plain text, not "newer"
  }
  try {
    // Throws on an unknown node or mark type. Not check(): an empty doc is fine here, the editor adds a paragraph.
    schema.nodeFromJSON(json)
    return false
  } catch {
    return true
  }
}
