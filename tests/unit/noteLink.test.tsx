import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Editor, getSchema } from '@tiptap/core'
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
import { linkCandidates } from '../../src/notes/noteLink'
import { NoteView } from '../../src/notes/NoteView'
import { PageTree } from '../../src/notes/PageTree'
import type { Page } from '../../src/notes/pageModel'
import { savePage } from '../../src/notes/pagesRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { plainText, searchPages } from '../../src/notes/searchModel'
import { BUILTIN_NOTE_TEMPLATES } from '../../src/templates/noteTemplates'
import { reviewContent } from '../../src/review/reviewNote'
import { weekStats } from '../../src/review/reviewModel'

const stats = weekStats({ date: '2026-12-16', today: '2026-12-16', weekStart: 1, waterGoal: 8, tasks: [], sessions: [], health: [], habits: [] })

const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id.toUpperCase(), content: '', parentId: null, order: 1000,
  updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const linkDoc = (id: string) => docString([richParagraph(['See ', { link: id }, ' for more'])])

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
