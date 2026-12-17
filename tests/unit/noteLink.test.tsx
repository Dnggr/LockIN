import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Editor, getSchema } from '@tiptap/core'
import type { Editor as ReactEditor } from '@tiptap/react'
import { MemoryRouter } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: vi.fn(() => true),
}))
vi.mock('../../src/notes/pagesRepo', () => ({
  createPage: vi.fn(() => 'new-id'),
  savePage: vi.fn(),
  trashPage: vi.fn(),
  restorePage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))
vi.mock('../../src/notes/versionsRepo', () => ({ listVersions: vi.fn(), saveVersion: vi.fn() }))
vi.mock('../../src/templates/templatesRepo', () => ({ createTemplate: vi.fn(), TEMPLATE_TOO_LARGE: 'x' }))

import { toMarkdown } from '../../src/account/markdown'
import { backlinksTo } from '../../src/notes/backlinks'
import { docString, heading, paragraph, richParagraph, tasks } from '../../src/notes/docBuilder'
import { noteExtensions } from '../../src/notes/noteExtensions'
import { linkCandidates, suggestItems, CREATE_PREFIX } from '../../src/notes/noteLink'
import { NoteView } from '../../src/notes/NoteView'
import { PageTree } from '../../src/notes/PageTree'
import type { Page } from '../../src/notes/pageModel'
import { savePage } from '../../src/notes/pagesRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { plainText, searchPages } from '../../src/notes/searchModel'
import { BUILTIN_NOTE_TEMPLATES } from '../../src/templates/noteTemplates'
import { parseAnswers, reviewContent } from '../../src/review/reviewNote'
import { weekStats } from '../../src/review/reviewModel'

const stats = weekStats({ date: '2026-12-16', today: '2026-12-16', weekStart: 1, waterGoal: 8, tasks: [], sessions: [], health: [], habits: [] })

const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id.toUpperCase(), content: '', parentId: null, order: 1000,
  updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const linkDoc = (id: string) => docString([richParagraph(['See ', { link: id }, ' for more'])])

beforeAll(() => {
  document.elementFromPoint = () => null
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { cleanup(); autosaver.dispose() })

describe('noteLink in every place content is read', () => {
  const extensions = noteExtensions({ createTask: () => null })

  it('the schema knows the node and stores only the page id', () => {
    const schema = getSchema(extensions)
    const doc = schema.nodeFromJSON(JSON.parse(linkDoc('abc')))
    doc.check()
    expect(JSON.stringify(doc.toJSON())).toContain('"attrs":{"pageId":"abc"}')
    expect(JSON.stringify(doc.toJSON())).not.toContain('title')
  })

  it('a headless editor keeps the link through a load and save', () => {
    const editor = new Editor({ extensions, content: JSON.parse(linkDoc('abc')) })
    expect(editor.getJSON()).toEqual(JSON.parse(linkDoc('abc')))
    editor.destroy()
  })

  it('docBuilder output, templates and the weekly review all load in the schema beside a link', () => {
    const schema = getSchema(extensions)
    const withLink = (content: string) => {
      const d = JSON.parse(content)
      d.content.push(richParagraph(['x', { link: 'abc' }]))
      schema.nodeFromJSON(d).check()
    }
    withLink(docString([heading(1, 'H'), paragraph('p'), tasks(['a'])]))
    for (const t of BUILTIN_NOTE_TEMPLATES) withLink(t.content)
    withLink(reviewContent(stats, { well: 'a', notWell: 'b', focus: 'c' }))
  })

  it('Markdown writes [[Title]], and [[Missing note]] when the title cannot be found', () => {
    const titles = new Map([['abc', 'Trip plan']])
    expect(toMarkdown(linkDoc('abc'), new Map(), (id) => titles.get(id) ?? null)).toBe('See [[Trip plan]] for more\n')
    expect(toMarkdown(linkDoc('gone'), new Map(), (id) => titles.get(id) ?? null)).toBe('See [[Missing note]] for more\n')
    expect(toMarkdown(linkDoc('abc'))).toBe('See [[Missing note]] for more\n')
  })

  it('search text includes the link title and follows a rename', () => {
    expect(plainText(linkDoc('abc'), () => 'Trip plan')).toBe('See Trip plan for more')
    expect(plainText(linkDoc('abc'))).toBe('See Missing note for more')
    const pages = [page('a', { title: 'Alpha', content: linkDoc('b') }), page('b', { title: 'Zebra stripes' })]
    expect(searchPages(pages, 'zebra').map((h) => h.id).sort()).toEqual(['a', 'b'])
    const renamed = [pages[0], page('b', { title: 'Quokka' })]
    expect(searchPages(renamed, 'zebra')).toEqual([])
    expect(searchPages(renamed, 'quokka').map((h) => h.id).sort()).toEqual(['a', 'b'])
    expect(searchPages([pages[0], page('b', { title: 'Zebra', deletedAt: 1 })], 'zebra').map((h) => h.id)).toEqual([])
  })
})

describe('linkCandidates', () => {
  const pages = [
    page('cur', { title: 'Plan current' }),
    page('a', { title: 'Weekly plan', updatedAt: 5 }),
    page('b', { title: 'Plan B', updatedAt: 1 }),
    page('c', { title: 'Plan A', updatedAt: 9 }),
    page('d', { title: 'Plan gone', deletedAt: 3 }),
  ]
  it('puts title starts first, then contains; leaves out the note itself and trashed notes', () => {
    expect(linkCandidates(pages, 'plan', 'cur').map((x) => x.id)).toEqual(['c', 'b', 'a'])
  })
  it('caps at 8', () => {
    const many = Array.from({ length: 20 }, (_, i) => page(`p${i}`, { title: `Note ${i}` }))
    expect(linkCandidates(many, '', null)).toHaveLength(8)
  })
})

describe('suggestItems', () => {
  const pages = [page('a', { title: 'Weekly plan' })]
  it('offers Create for a query that matches nothing, when creating is possible', () => {
    expect(suggestItems(pages, 'brand new ', null, true)).toEqual([{ id: `${CREATE_PREFIX}brand new`, title: 'brand new', create: true }])
  })
  it('has no Create row for a match, an empty query, or when creating is not possible', () => {
    expect(suggestItems(pages, 'plan', null, true).map((x) => x.id)).toEqual(['a'])
    expect(suggestItems([], '', null, true)).toEqual([])
    expect(suggestItems(pages, 'zzz', null, false)).toEqual([])
  })
})

describe('backlinksTo', () => {
  it('finds live notes that link here and skips itself, trash and text that only mentions the id', () => {
    const pages = [
      page('t'),
      page('a', { content: linkDoc('t'), updatedAt: 1 }),
      page('b', { content: linkDoc('t'), updatedAt: 2 }),
      page('c', { content: linkDoc('t'), deletedAt: 1 }),
      page('d', { content: docString([paragraph('t is a letter')]) }),
      page('e', { content: linkDoc('other') }),
      page('f', { content: 'not json t "noteLink"' }),
      page('t2', { content: linkDoc('t2') }),
    ]
    expect(backlinksTo(pages, 't').map((p) => p.id)).toEqual(['b', 'a'])
    expect(backlinksTo(pages, 't2')).toEqual([])
  })
})

describe('rendered links', () => {
  const setPages = (pages: Page[]) => act(() => usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages }))
  const renderNote = (id: string) => render(<MemoryRouter><NoteView pageId={id} /></MemoryRouter>)

  it('shows the current title as a link to the note, and a rename updates it', async () => {
    setPages([page('a', { title: 'Host', content: linkDoc('b') }), page('b', { title: 'Old name' })])
    renderNote('a')
    const link = await screen.findByRole('link', { name: 'Old name' })
    expect(link.getAttribute('href')).toBe('/page/b')
    setPages([page('a', { title: 'Host', content: linkDoc('b') }), page('b', { title: 'New name' })])
    expect(await screen.findByRole('link', { name: 'New name' })).toBeTruthy()
  })

  it('shows Missing note, muted and struck through, for a trashed or absent target', async () => {
    setPages([page('a', { title: 'Host', content: linkDoc('b') }), page('b', { title: 'B', deletedAt: 1 })])
    renderNote('a')
    const missing = await screen.findByText('Missing note')
    expect(missing.className).toContain('line-through')
    expect(screen.queryByRole('link', { name: 'B' })).toBeNull()
  })

  it('Untitled when the target has no title', async () => {
    setPages([page('a', { title: 'Host', content: linkDoc('b') }), page('b', { title: '' })])
    renderNote('a')
    expect((await screen.findAllByRole('link', { name: 'Untitled' })).length).toBeGreaterThan(0)
  })

  it('Linked from lists notes that link here and is hidden when none do', async () => {
    setPages([page('a', { title: 'Host' }), page('b', { title: 'Source note', content: linkDoc('a') })])
    renderNote('a')
    expect(screen.getByRole('heading', { name: 'Linked from' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Source note' }).getAttribute('href')).toBe('/page/b')
    setPages([page('a', { title: 'Host' }), page('b', { title: 'Source note' })])
    expect(screen.queryByText('Linked from')).toBeNull()
  })
})

describe('pins', () => {
  const setPages = (pages: Page[]) => act(() => usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages }))
  const renderTree = () => render(<MemoryRouter><PageTree /></MemoryRouter>)

  it('has no Pinned section until a live note is pinned; a trashed one leaves it', () => {
    setPages([page('a', { title: 'Alpha' })])
    renderTree()
    expect(screen.queryByText('Pinned')).toBeNull()
    setPages([page('a', { title: 'Alpha', pinned: true })])
    expect(screen.getByText('Pinned')).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Pinned notes' })).toBeTruthy()
    setPages([page('a', { title: 'Alpha', pinned: true, deletedAt: 4 })])
    expect(screen.queryByText('Pinned')).toBeNull()
  })

  it('the row menu pins and unpins', async () => {
    setPages([page('a', { title: 'Alpha' }), page('b', { title: 'Beta', pinned: true })])
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Pin to top' }))
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'a', { pinned: true })
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }))
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'b', { pinned: false })
  })
})

describe('unknown content from a newer LockIN (P7-15)', () => {
  const future = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'keep me' }] }, { type: 'futureThing' }] })
  const NOTICE = 'This note uses a feature from a newer LockIN. Update LockIN to edit it.'
  const setPages = (pages: Page[]) => act(() => usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages }))

  it('is read-only, shows the notice and never saves, on typing, title edits, blur and leaving', () => {
    setPages([page('a', { title: 'Host', content: future })])
    const { unmount } = render(<MemoryRouter><NoteView pageId="a" /></MemoryRouter>)
    expect(screen.getByText(NOTICE)).toBeTruthy()
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: ReactEditor }
    expect(pm.getAttribute('contenteditable')).toBe('false')
    const titleInput = screen.getByDisplayValue('Host') as HTMLTextAreaElement
    expect(titleInput.readOnly).toBe(true)
    act(() => { pm.editor.commands.insertContentAt(1, 'typed') })
    fireEvent.change(titleInput, { target: { value: 'Changed' } })
    autosaver.flush()
    autosaver.appHidden()
    unmount() // route change
    autosaver.flush()
    expect(savePage).not.toHaveBeenCalled()
  })

  it('a trashed note is read-only too: no typing, no title edits, no saving', () => {
    setPages([page('a', { title: 'Gone', content: linkDoc('b'), deletedAt: 5 })])
    render(<MemoryRouter><NoteView pageId="a" /></MemoryRouter>)
    const pm = document.querySelector('.ProseMirror') as HTMLElement
    expect(pm.getAttribute('contenteditable')).toBe('false')
    expect((screen.getByDisplayValue('Gone') as HTMLTextAreaElement).readOnly).toBe(true)
    expect((screen.getByRole('button', { name: 'Bold' }) as HTMLButtonElement).disabled).toBe(true)
    // Restoring makes it editable again.
    act(() => usePagesStore.setState({ pages: [page('a', { title: 'Gone', content: linkDoc('b') })] }))
    expect(pm.getAttribute('contenteditable')).toBe('true')
    expect((screen.getByRole('button', { name: 'Bold' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('a readable note has no notice and is editable', () => {
    setPages([page('a', { title: 'Host', content: linkDoc('b') })])
    render(<MemoryRouter><NoteView pageId="a" /></MemoryRouter>)
    expect(screen.queryByText(NOTICE)).toBeNull()
    expect(document.querySelector('.ProseMirror')?.getAttribute('contenteditable')).toBe('true')
  })

  it('the version preview is read-only with the notice, and Restore is disabled', async () => {
    const { listVersions } = await import('../../src/notes/versionsRepo')
    const { VersionHistoryView } = await import('../../src/notes/VersionHistoryView')
    const { Route, Routes } = await import('react-router')
    vi.mocked(listVersions).mockResolvedValue([{ id: 'v9', content: future, savedAt: 1, deviceName: 'Laptop' }])
    setPages([page('a', { title: 'Host' })])
    render(
      <MemoryRouter initialEntries={['/page/a/history']}>
        <Routes><Route path="/page/:id/history" element={<VersionHistoryView />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText(NOTICE)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Restore this version' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('link text elsewhere', () => {
  it('the weekly review keeps a link as the target title when it reads the answers back', () => {
    const content = docString([heading(2, 'What went well?'), richParagraph(['Met ', { link: 'x' }, ' and ', { link: 'gone' }])])
    const titleOf = (id: string) => (id === 'x' ? 'Trip plan' : null)
    expect(parseAnswers(content, titleOf)?.well).toBe('Met Trip plan and Missing note')
  })

  it('plain-text copy gives [[Title]] from the pages, [[Missing note]] otherwise', () => {
    act(() => usePagesStore.setState({ pages: [page('b', { title: 'Trip plan' }), page('c', { title: 'C', deletedAt: 1 })] }))
    const editor = new Editor({ extensions: noteExtensions({ createTask: () => null }), content: { type: 'doc', content: [richParagraph([{ link: 'b' }, ' ', { link: 'c' }, ' ', { link: 'zz' }]) as never] } })
    expect(editor.getText()).toBe('[[Trip plan]] [[Missing note]] [[Missing note]]')
    editor.destroy()
  })

  it('the search cache parses a note with links once, and a rename still reaches the text', () => {
    const host = page('h', { content: linkDoc('t'), updatedAt: 7 })
    const parse = vi.spyOn(JSON, 'parse')
    searchPages([host, page('t', { title: 'Zebra' })], 'zebra')
    const first = parse.mock.calls.length
    searchPages([host, page('t', { title: 'Zebra' })], 'stripe')
    searchPages([host, page('t', { title: 'Zebra' })], 'zebra')
    expect(parse.mock.calls.length).toBe(first) // no re-parse of h (nor of t)
    expect(searchPages([host, page('t', { title: 'Quokka' })], 'zebra')).toEqual([])
    expect(searchPages([host, page('t', { title: 'Quokka' })], 'quokka').map((x) => x.id).sort()).toEqual(['h', 't'])
    parse.mockRestore()
  })
})

describe('pinned order', () => {
  it('lists untitled notes last', () => {
    act(() => usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages: [page('u', { title: '', pinned: true }), page('b', { title: 'Beta', pinned: true }), page('a', { title: 'Alpha', pinned: true })] }))
    render(<MemoryRouter><PageTree /></MemoryRouter>)
    const names = screen.getAllByRole('list', { name: 'Pinned notes' })[0].querySelectorAll('a')
    expect([...names].map((a) => a.textContent)).toEqual(['Alpha', 'Beta', 'Untitled'])
  })
})
