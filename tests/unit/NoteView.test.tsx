import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { MemoryRouter } from 'react-router'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() } }))
vi.mock('../../src/notes/pagesRepo', () => ({
  savePage: vi.fn(),
  restorePage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))
vi.mock('../../src/notes/versionsRepo', () => ({ saveVersion: vi.fn() }))

import { restorePage, savePage } from '../../src/notes/pagesRepo'
import { saveVersion } from '../../src/notes/versionsRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { NoteView } from '../../src/notes/NoteView'
import { requestNoteFocus, useNoteFocus } from '../../src/notes/noteFocus'
import type { Page } from '../../src/notes/pageModel'
import type { Editor } from '@tiptap/react'

// ProseMirror measures layout; jsdom has none.
beforeAll(() => {
  document.elementFromPoint = () => null
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

const doc = (text: string) =>
  JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

const page = (patch: Partial<Page> = {}): Page => ({
  id: 'p1', title: 'Hello', content: doc('first'), parentId: null, order: 0,
  updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

const setPage = (p: Page) => act(() => usePagesStore.setState({ pages: [p] }))
const editorText = () => document.querySelector('.ProseMirror')?.textContent
// TipTap attaches the editor to its root element.
const editor = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [page()] })
})
afterEach(() => {
  cleanup()
  autosaver.dispose()
  autosaver.flush() // drop anything pending so tests stay independent
  vi.useRealTimers()
})

describe('NoteView', () => {
  it('renders nothing when the page is missing', () => {
    const { container } = render(<MemoryRouter><NoteView pageId="nope" /></MemoryRouter>)
    expect(container.innerHTML).toBe('')
  })

  it('focuses the title of a page that was just created', () => {
    requestNoteFocus('p1', 'title')
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Title' }))
    expect(useNoteFocus.getState().pending).toBeNull()
  })

  it('focuses the body when asked, and ignores a request for another page', () => {
    requestNoteFocus('other', 'body')
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(document.activeElement).toBe(document.body)
    act(() => requestNoteFocus('p1', 'body'))
    expect(document.activeElement).toBe(document.querySelector('.ProseMirror'))
  })

  it('the title is a wrapping field that keeps newlines out', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    const t = screen.getByRole('textbox', { name: 'Title' })
    expect(t.tagName).toBe('TEXTAREA')
    fireEvent.change(t, { target: { value: 'two\nlines\r\nhere' } })
    expect((t as HTMLTextAreaElement).value).toBe('two lines here')
  })

  it('shows the stored title and content', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.getByDisplayValue('Hello')).toBeTruthy()
    expect(editorText()).toBe('first')
  })

  it('saves the title once 2000 ms after typing stops', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    fireEvent.change(screen.getByDisplayValue('Hello'), { target: { value: 'New title' } })
    vi.advanceTimersByTime(1999)
    expect(savePage).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][1]).toBe('p1')
    // Title edit must not wipe the body.
    expect(vi.mocked(savePage).mock.calls[0][2]).toEqual({ title: 'New title', content: doc('first') })
  })

  it('mounting alone never saves', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    vi.advanceTimersByTime(5000)
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a store update while not dirty updates the editor and title', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    setPage(page({ title: 'Remote title', content: doc('remote text') }))
    expect(editorText()).toBe('remote text')
    expect(screen.getByDisplayValue('Remote title')).toBeTruthy()
    vi.advanceTimersByTime(5000)
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a store update while dirty keeps the local text', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    // isDirty is per page: a title edit makes the page dirty.
    fireEvent.change(screen.getByDisplayValue('Hello'), { target: { value: 'Local title' } })
    setPage(page({ title: 'Remote title', content: doc('remote text') }))
    expect(editorText()).toBe('first')
    expect(screen.getByDisplayValue('Local title')).toBeTruthy()
  })

  it('empty content renders an empty editor', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    setPage(page({ content: '' }))
    expect(editorText()).toBe('')
  })

  it('shows the full banner at 500_000 bytes', () => {
    const big = doc('a'.repeat(500_000))
    usePagesStore.setState({ pages: [page({ content: big })] })
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.getByText('Note is full (500 KB). New text will not be added.')).toBeTruthy()
  })

  it('while full, typing is rejected but deleting works and nothing is dropped', () => {
    const big = doc('a'.repeat(500_000))
    usePagesStore.setState({ pages: [page({ content: big })] })
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    const before = editor().getText().length
    act(() => { editor().commands.insertContentAt(1, 'more') })
    expect(editor().getText().length).toBe(before)
    act(() => { editor().commands.deleteRange({ from: 1, to: 11 }) })
    expect(editor().getText().length).toBe(before - 10)
  })

  it('typing in the editor marks the page dirty and saves the content', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    act(() => { editor().commands.insertContentAt(1, 'typed ') })
    setPage(page({ content: doc('remote text') }))
    expect(editorText()).toBe('typed first')
    vi.advanceTimersByTime(2000)
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(JSON.parse(vi.mocked(savePage).mock.calls[0][2].content as string).content[0].content[0].text).toBe('typed first')
  })

  it('a remote update back to the content first handed to the editor is shown (probe)', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    act(() => { editor().commands.insertContentAt(1, 'typed ') })
    vi.advanceTimersByTime(2000) // saved, no longer dirty
    const saved = vi.mocked(savePage).mock.calls[0][2].content as string
    setPage(page({ content: saved })) // own echo
    expect(editorText()).toBe('typed first')
    setPage(page({ content: doc('first') }))
    expect(editorText()).toBe('first')
  })

  it('a paste that would exceed 500_000 bytes from an ok state is rejected and shows the full banner', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.queryByText('Note is full (500 KB). New text will not be added.')).toBeNull()
    act(() => {
      editor().chain().setMeta('uiEvent', 'paste').insertContentAt(1, 'x'.repeat(510_000)).run()
    })
    expect(editorText()).toBe('first')
    expect(screen.getByText('Note is full (500 KB). New text will not be added.')).toBeTruthy()
    vi.advanceTimersByTime(5000)
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a large non-paste insert over the limit is rejected too', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    act(() => { editor().commands.insertContentAt(1, 'x'.repeat(510_000)) })
    expect(editorText()).toBe('first')
    expect(screen.getByText('Note is full (500 KB). New text will not be added.')).toBeTruthy()
  })

  it('a small paste well under the limit goes through and clears the rejected banner', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    act(() => { editor().chain().setMeta('uiEvent', 'paste').insertContentAt(1, 'x'.repeat(510_000)).run() })
    act(() => { editor().chain().setMeta('uiEvent', 'paste').insertContentAt(1, 'pasted ').run() })
    expect(editorText()).toBe('pasted first')
    expect(screen.queryByText('Note is full (500 KB). New text will not be added.')).toBeNull()
  })

  it('shows the near banner from 450_000 bytes', () => {
    usePagesStore.setState({ pages: [page({ content: doc('a'.repeat(460_000)) })] })
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.getByText('This note is close to the 500 KB limit.')).toBeTruthy()
  })

  it('closes the page on unmount, flushing pending edits', () => {
    const { unmount } = render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    fireEvent.change(screen.getByDisplayValue('Hello'), { target: { value: 'Bye' } })
    unmount()
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][2]).toMatchObject({ title: 'Bye' })
  })

  it('switching pageId saves the pending edit to the old page', () => {
    usePagesStore.setState({ pages: [page(), page({ id: 'p2', title: 'Second' })] })
    const { rerender } = render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    fireEvent.change(screen.getByDisplayValue('Hello'), { target: { value: 'A edit' } })
    rerender(<MemoryRouter><NoteView pageId="p2" /></MemoryRouter>)
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][1]).toBe('p1')
    expect(screen.getByDisplayValue('Second')).toBeTruthy()
  })

  it("another device's text replacing saved local edits first puts the local text in history", () => {
    const { unmount } = render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    act(() => { editor().commands.insertContentAt(1, 'offline ') })
    vi.advanceTimersByTime(2000) // autosaved, no longer dirty
    const mine = vi.mocked(savePage).mock.calls[0][2].content as string
    setPage(page({ content: doc('from B') }))
    expect(editorText()).toBe('from B')
    act(() => { editor().commands.insertContentAt(1, 'more ') })
    unmount()
    const copies = vi.mocked(saveVersion).mock.calls.map((c) => c[2])
    expect(copies).toContain(mine)
    expect(copies[copies.length - 1]).toContain('more from B')
  })

  it('own echo or a title-only change writes no history copy', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    act(() => { editor().commands.insertContentAt(1, 'typed ') })
    vi.advanceTimersByTime(2000)
    const saved = vi.mocked(savePage).mock.calls[0][2].content as string
    setPage(page({ content: saved }))
    setPage(page({ title: 'Remote title', content: saved }))
    expect(screen.getByDisplayValue('Remote title')).toBeTruthy()
    expect(saveVersion).not.toHaveBeenCalled()
  })

  it('a trashed page shows a banner with Restore and is read-only until restored', () => {
    const trashed = page({ deletedAt: 7 })
    usePagesStore.setState({ pages: [trashed] })
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.getByText('This page is in Trash.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(restorePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(restorePage).mock.calls[0][1]).toEqual([trashed])
    expect(vi.mocked(restorePage).mock.calls[0][2]).toBe('p1')
    expect(editor().isEditable).toBe(false)
  })

  it('a live page shows no trash banner', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.queryByText('This page is in Trash.')).toBeNull()
  })

  it('the title input is capped at 1000 characters', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.getByDisplayValue('Hello').getAttribute('maxlength')).toBe('1000')
  })
})

describe('NoteView history link', () => {
  it('links to the version history screen', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'History' }).getAttribute('href')).toBe('/page/p1/history')
  })

  it('Enter in the title moves focus to the start of the body and leaves the title alone', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    const title = screen.getByDisplayValue('Hello')
    title.focus()
    fireEvent.keyDown(title, { key: 'Enter' })
    expect(editor().isFocused).toBe(true)
    expect(editor().state.selection.from).toBe(1)
    expect((title as HTMLInputElement).value).toBe('Hello')
  })

  it('Enter while composing is ignored; ArrowDown moves on only from the end of the title', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    const title = screen.getByDisplayValue('Hello') as HTMLInputElement
    title.focus()
    fireEvent.keyDown(title, { key: 'Enter', isComposing: true })
    expect(document.activeElement).toBe(title)
    title.setSelectionRange(1, 1)
    fireEvent.keyDown(title, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(title)
    title.setSelectionRange(5, 5)
    fireEvent.keyDown(title, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(document.querySelector('.ProseMirror'))
  })

  it('shows the placeholder only while the note is empty', () => {
    usePagesStore.setState({ pages: [page({ content: '' })] })
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    expect(document.querySelector('p.is-editor-empty')?.getAttribute('data-placeholder')).toBe('Start writing…')
  })

  it('the Bold button bolds the selection without stealing focus, and aria-pressed follows', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    const ed = editor()
    act(() => { ed.chain().focus().selectAll().run() })
    const bold = screen.getByRole('button', { name: 'Bold' })
    expect(bold.getAttribute('aria-pressed')).toBe('false')
    expect(fireEvent.mouseDown(bold)).toBe(false) // default prevented: focus stays in the editor
    fireEvent.click(bold)
    expect(ed.isActive('bold')).toBe(true)
    expect(screen.getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed')).toBe('true')
    expect(editorText()).toBe('first')
  })

  it('the Heading button shows any heading level as pressed and turns it back into a paragraph', () => {
    render(<MemoryRouter><NoteView pageId="p1" /></MemoryRouter>)
    const ed = editor()
    act(() => { ed.chain().focus().setTextSelection(2).setHeading({ level: 1 }).run() })
    expect(ed.isActive('heading', { level: 1 })).toBe(true)
    expect(screen.getByRole('button', { name: 'Heading' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Heading' }))
    expect(ed.isActive('heading')).toBe(false)
    expect(ed.isActive('paragraph')).toBe(true)
    expect(screen.getByRole('button', { name: 'Heading' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Heading' }))
    expect(ed.isActive('heading', { level: 2 })).toBe(true)
  })
})
