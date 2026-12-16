import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: vi.fn(() => true),
}))
vi.mock('../../src/notes/pagesRepo', () => ({
  savePage: vi.fn(),
  restorePage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))
vi.mock('../../src/notes/versionsRepo', () => ({ saveVersion: vi.fn() }))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  createTask: vi.fn(() => 't1'),
  setTaskDone: vi.fn(),
}))

import { savePage } from '../../src/notes/pagesRepo'
import { createTask, setTaskDone } from '../../src/tasks/tasksRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { NoteView } from '../../src/notes/NoteView'
import { parseContent } from '../../src/notes/NoteEditor'
import type { Page } from '../../src/notes/pageModel'
import type { Task } from '../../src/tasks/taskModel'
import type { Editor, JSONContent } from '@tiptap/react'

beforeAll(() => {
  document.elementFromPoint = () => null
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const docOf = (...content: JSONContent[]) => JSON.stringify({ type: 'doc', content })
const linkedItem = (text: string, taskId: string | null, checked = false): JSONContent => ({
  type: 'taskList',
  content: [{ type: 'taskItem', attrs: { checked, taskId }, content: [p(text)] }],
})

const page = (content: string): Page => ({
  id: 'p1', title: 'Hello', content, parentId: null, order: 0,
  updatedAt: 0, syncedAt: null, deletedAt: null,
})
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: 'p1', seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

const editor = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor
const pm = () => document.querySelector('.ProseMirror') as HTMLElement
const taskItems = () => {
  const out: JSONContent[] = []
  const walk = (n: JSONContent) => { if (n.type === 'taskItem') out.push(n); n.content?.forEach(walk) }
  walk(editor().getJSON())
  return out
}
const ctrlShiftT = () => fireEvent.keyDown(pm(), { key: 'T', code: 'KeyT', keyCode: 84, ctrlKey: true, shiftKey: true })

async function open(content: string, tasks: Task[] = [], serverSynced = false) {
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [page(content)] })
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced, tasks })
  render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
  await act(async () => {}) // node views render after a microtask
}
/** Puts the cursor inside the first text matching `text`. */
function cursorIn(text: string) {
  let pos = -1
  editor().state.doc.descendants((n, at) => {
    if (pos === -1 && n.isText && n.text?.includes(text)) pos = at + n.text.indexOf(text) + 1
  })
  pm().tabIndex = 0 // jsdom only focuses elements it knows are focusable; contenteditable is not one
  act(() => {
    editor().commands.focus(pos)
    pm().focus() // TipTap focuses on the next animation frame; do it now
  })
}
/** The doc's blocks without the empty paragraph TipTap keeps after a trailing list. */
const blocks = () => {
  const content = editor().getJSON().content ?? []
  const last = content[content.length - 1]
  return last?.type === 'paragraph' && !last.content ? content.slice(0, -1) : content
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  cleanup()
  autosaver.dispose()
  autosaver.flush()
  vi.useRealTimers()
})

describe('Make task', () => {
  it('Ctrl+Shift+T on a paragraph creates a task and links the line', async () => {
    await open(docOf(p('Send email')))
    cursorIn('email')
    act(() => { ctrlShiftT() })
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'Send email', pageId: 'p1' })
    expect(taskItems()).toEqual([{ type: 'taskItem', attrs: { checked: false, taskId: 't1' }, content: [p('Send email')] }])
  })

  it('running it again on a linked line does nothing', async () => {
    await open(docOf(p('Send email')))
    cursorIn('email')
    act(() => { ctrlShiftT() })
    const json = JSON.stringify(editor().getJSON())
    act(() => { ctrlShiftT() })
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(editor().getJSON())).toBe(json)
  })

  it('the new line is saved by autosave', async () => {
    await open(docOf(p('Send email')))
    cursorIn('email')
    act(() => { ctrlShiftT() })
    vi.advanceTimersByTime(2000)
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][2].content).toContain('"taskId":"t1"')
  })

  it('trims the title, and an empty line becomes "Untitled task"', async () => {
    await open(docOf(p('  padded  '), { type: 'paragraph' }))
    cursorIn('padded')
    act(() => { editor().commands.makeTask() })
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'padded', pageId: 'p1' })
    act(() => { editor().commands.focus('end') })
    act(() => { editor().commands.makeTask() })
    expect(vi.mocked(createTask).mock.calls[1][1]).toEqual({ title: 'Untitled task', pageId: 'p1' })
  })

  it('links an unlinked task item in place', async () => {
    await open(docOf(linkedItem('Plain box', null)))
    cursorIn('Plain')
    act(() => { editor().commands.makeTask() })
    expect(blocks()).toEqual([linkedItem('Plain box', 't1')])
  })

  it('a bullet item becomes a task item in a new task list at that position', async () => {
    const bullet = (...texts: string[]): JSONContent => ({
      type: 'bulletList', content: texts.map((t) => ({ type: 'listItem', content: [p(t)] })),
    })
    await open(docOf(bullet('a', 'b', 'c')))
    cursorIn('b')
    act(() => { editor().commands.makeTask() })
    expect(blocks()).toEqual([bullet('a'), linkedItem('b', 't1'), bullet('c')])
  })

  it('a heading becomes a linked task item', async () => {
    await open(docOf({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plan trip' }] }))
    cursorIn('trip')
    act(() => { editor().commands.makeTask() })
    expect(blocks()).toEqual([linkedItem('Plan trip', 't1')])
  })

  it('inside a code block does nothing', async () => {
    await open(docOf({ type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'code here' }] }))
    cursorIn('code')
    const json = JSON.stringify(editor().getJSON())
    act(() => { ctrlShiftT() })
    expect(createTask).not.toHaveBeenCalled()
    expect(JSON.stringify(editor().getJSON())).toBe(json)
  })

  it('with a selection over several lines only the head line becomes a task', async () => {
    await open(docOf(p('one'), p('two')))
    const two = editor().state.doc.content.size - 2
    act(() => { editor().commands.setTextSelection({ from: 2, to: two }) })
    act(() => { editor().commands.makeTask() })
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'two', pageId: 'p1' })
    expect(blocks()).toEqual([p('one'), linkedItem('two', 't1')])
  })

  it('works on a full note: the small conversion passes the size guard, so no task is left without its line', async () => {
    await open(docOf(p('a'.repeat(500_000)), p('Send email')))
    expect(screen.getByText('Note is full (500 KB). New text will not be added.')).toBeTruthy()
    cursorIn('Send')
    act(() => { editor().commands.makeTask() })
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(taskItems()[0].attrs?.taskId).toBe('t1')
  })

  it('Enter at the end of a linked line starts an unlinked item', async () => {
    await open(docOf(linkedItem('Linked', 't1')), [task('t1')])
    act(() => { editor().commands.focus('end') })
    act(() => { editor().commands.splitListItem('taskItem') })
    expect(taskItems().map((i) => i.attrs?.taskId)).toEqual(['t1', null])
  })
})

describe('Linked checkbox', () => {
  it('a done task shows checked even though the node attr is false', async () => {
    await open(docOf(linkedItem('Send email', 't1', false)), [task('t1', { status: 'done' })])
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
  })

  it('clicking calls setTaskDone and stores the checked attr', async () => {
    const t = task('t1')
    await open(docOf(linkedItem('Send email', 't1')), [t, task('other', { deletedAt: 5 })])
    act(() => { fireEvent.click(screen.getByRole('checkbox')) })
    expect(setTaskDone).toHaveBeenCalledTimes(1)
    const [, calledTask, done, ids] = vi.mocked(setTaskDone).mock.calls[0]
    expect(calledTask).toBe(t)
    expect(done).toBe(true)
    expect([...ids].sort()).toEqual(['other', 't1'])
    expect(taskItems()[0].attrs?.checked).toBe(true)
  })

  it('ticking the task elsewhere updates the box and does not write the note', async () => {
    await open(docOf(linkedItem('Send email', 't1')), [task('t1')])
    act(() => { useTasksStore.setState({ tasks: [task('t1', { status: 'done' })] }) })
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
    vi.advanceTimersByTime(5000)
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a missing task (not downloaded yet): the box is disabled, nothing changes, no link', async () => {
    await open(docOf(linkedItem('Send email', 'gone', true)))
    const box = screen.getByRole('checkbox') as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(box.disabled).toBe(true)
    expect(box.title).toBe('Task is still syncing')
    expect(screen.queryByRole('link', { name: '→ Task' })).toBeNull()
    await act(async () => { fireEvent.click(box) })
    expect(setTaskDone).not.toHaveBeenCalled()
    expect(taskItems()[0].attrs?.checked).toBe(true)
    vi.advanceTimersByTime(5000)
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a purged task (store loaded and server answered): a plain box from its own attr, enabled, no link', async () => {
    await open(docOf(linkedItem('Send email', 'gone', true)), [], true)
    const box = screen.getByRole('checkbox') as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(box.disabled).toBe(false)
    expect(box.title).toBe('')
    expect(screen.queryByRole('link', { name: '→ Task' })).toBeNull()
    act(() => { fireEvent.click(box) })
    expect(setTaskDone).not.toHaveBeenCalled()
    expect(taskItems()[0].attrs?.checked).toBe(false)
  })

  it('an absent task while the store has not loaded stays missing', async () => {
    usePagesStore.setState({ uid: 'u1', loaded: true, pages: [page(docOf(linkedItem('Send email', 'gone', true)))] })
    useTasksStore.setState({ uid: 'u1', loaded: false, serverSynced: true, tasks: [] })
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    await act(async () => {})
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
  })

  it('an absent task offline before any sync stays missing (a tick could be lost when it arrives)', async () => {
    const sync = await import('../../src/sync/index')
    vi.mocked(sync.isOnline).mockReturnValue(false)
    try {
      usePagesStore.setState({ uid: 'u1', loaded: true, pages: [page(docOf(linkedItem('Send email', 'gone', true)))] })
      useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: false, tasks: [] })
      render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
      await act(async () => {})
      expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
    } finally {
      vi.mocked(sync.isOnline).mockReturnValue(true)
    }
  })

  it('clicking when the stored attr already matches the new state does not write the note', async () => {
    // Done elsewhere, then unticked here: the line's own attr is already false.
    await open(docOf(linkedItem('Send email', 't1', false)), [task('t1', { status: 'done' })])
    act(() => { fireEvent.click(screen.getByRole('checkbox')) })
    expect(setTaskDone).toHaveBeenCalledTimes(1)
    expect(vi.mocked(setTaskDone).mock.calls[0][2]).toBe(false)
    vi.advanceTimersByTime(5000)
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a trashed task: plain checkbox from its own attr, no link, no repo call', async () => {
    await open(docOf(linkedItem('Send email', 't1', true)), [task('t1', { status: 'open', deletedAt: 9 })])
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('link', { name: '→ Task' })).toBeNull()
    act(() => { fireEvent.click(screen.getByRole('checkbox')) })
    expect(setTaskDone).not.toHaveBeenCalled()
    expect(taskItems()[0].attrs?.checked).toBe(false)
  })

  it('a linked line shows a "→ Task" link to the task, outside the stored text', async () => {
    await open(docOf(linkedItem('Send email', 't1')), [task('t1')])
    expect(screen.getByRole('link', { name: '→ Task' }).getAttribute('href')).toBe('/tasks/t1')
    expect(editor().state.doc.textContent).toBe('Send email')
    expect(JSON.stringify(editor().getJSON())).not.toContain('→')
  })

  it('an unlinked task item shows no link', async () => {
    await open(docOf(linkedItem('Plain', null)))
    expect(screen.queryByRole('link', { name: '→ Task' })).toBeNull()
  })
})

describe('Phase 1 notes', () => {
  it('opening a note whose task items have no taskId writes nothing', async () => {
    const phase1 = docOf({
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: true }, content: [p('old done')] },
        { type: 'taskItem', attrs: { checked: false }, content: [p('old open')] },
      ],
    })
    const markDirty = vi.spyOn(autosaver, 'change')
    await open(phase1)
    expect(screen.getAllByRole('checkbox').map((b) => (b as HTMLInputElement).checked)).toEqual([true, false])
    vi.advanceTimersByTime(5000)
    expect(markDirty).not.toHaveBeenCalled()
    expect(savePage).not.toHaveBeenCalled()
    markDirty.mockRestore()
  })
})

describe('taskId storage', () => {
  it('survives a JSON round trip through parseContent', async () => {
    const stored = docOf(linkedItem('Send email', 't1', true))
    await open(stored)
    expect(JSON.stringify(editor().getJSON())).toBe(JSON.stringify(parseContent(stored)))
  })

  it('a remote apply keeps taskId', async () => {
    await open(docOf(p('first')))
    act(() => { usePagesStore.setState({ pages: [page(docOf(linkedItem('Remote', 't9')))] }) })
    expect(taskItems()[0].attrs?.taskId).toBe('t9')
  })

  it('renders data-task-id only when set and parses it back from HTML', async () => {
    await open(docOf(linkedItem('A', 't1'), linkedItem('B', null)))
    const html = editor().getHTML()
    expect(html.match(/data-task-id="t1"/g)?.length).toBe(1)
    expect(html.match(/data-task-id/g)?.length).toBe(1)
    act(() => { editor().commands.setContent(html) })
    expect(taskItems().map((i) => i.attrs?.taskId)).toEqual(['t1', null])
  })
})

describe('Make task button', () => {
  const button = () => screen.getByRole('button', { name: 'Make task' })

  it('is disabled until the editor is focused on a convertible line, then makes the task', async () => {
    await open(docOf(p('Send email')))
    expect(button().getAttribute('title')).toBe('Make task (Ctrl+Shift+T)')
    expect((button() as HTMLButtonElement).disabled).toBe(true)
    cursorIn('email')
    expect((button() as HTMLButtonElement).disabled).toBe(false)
    act(() => { fireEvent.click(button()) })
    expect(createTask).toHaveBeenCalledTimes(1)
    expect((button() as HTMLButtonElement).disabled).toBe(true) // now linked
  })

  it('is disabled in a code block', async () => {
    await open(docOf({ type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'code' }] }))
    cursorIn('code')
    expect((button() as HTMLButtonElement).disabled).toBe(true)
  })
})
