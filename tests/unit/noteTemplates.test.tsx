import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskList } from '@tiptap/extension-task-list'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { contentBytes, NOTE_LIMIT_BYTES } from '../../src/notes/pageModel'
import { LinkedTask } from '../../src/notes/linkedTask'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({ id: 'tid' })),
  collection: vi.fn(() => ({})),
  setDoc: vi.fn(),
}))

import { BUILTIN_NOTE_TEMPLATES } from '../../src/templates/noteTemplates'
import { createTemplate, TEMPLATE_TOO_LARGE } from '../../src/templates/templatesRepo'
import { setDoc } from 'firebase/firestore'

describe('built-in note templates', () => {
  it('are Meeting notes, Class notes and Project plan, not deletable (id null)', () => {
    expect(BUILTIN_NOTE_TEMPLATES.map((t) => [t.id, t.name])).toEqual([
      [null, 'Meeting notes'], [null, 'Class notes'], [null, 'Project plan'],
    ])
  })

  it.each(BUILTIN_NOTE_TEMPLATES.map((t) => [t.name, t] as const))('the editor renders %s', (_n, t) => {
    const editor = new Editor({
      extensions: [StarterKit, TaskList, LinkedTask.configure({ nested: true, createTask: null })],
      content: JSON.parse(t.content),
    })
    expect(editor.getHTML()).toContain('<h2>')
    expect(editor.getJSON().content!.some((n) => n.type === 'heading')).toBe(true)
    expect(contentBytes(t.content)).toBeLessThan(NOTE_LIMIT_BYTES)
    editor.destroy()
  })
})

describe('createTemplate size limit', () => {
  const ctx = { db: {} as never, uid: 'u', run: vi.fn() }
  beforeEach(() => vi.clearAllMocks())
  it('refuses content over the note limit and writes nothing', () => {
    expect(createTemplate(ctx, { name: 'Big', content: 'x'.repeat(NOTE_LIMIT_BYTES + 1) })).toBe(TEMPLATE_TOO_LARGE)
    expect(ctx.run).not.toHaveBeenCalled()
    expect(setDoc).not.toHaveBeenCalled()
  })
  it('accepts content at the limit', () => {
    const r = createTemplate(ctx, { name: 'Edge', content: 'x'.repeat(NOTE_LIMIT_BYTES) })
    expect(r).not.toBe(TEMPLATE_TOO_LARGE)
    expect(ctx.run).toHaveBeenCalledTimes(1)
  })
})
