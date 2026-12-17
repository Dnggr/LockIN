import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
const online = vi.hoisted(() => ({ value: true }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => online.value }))
vi.mock('../../src/notes/pagesRepo', () => ({
  createPage: vi.fn(() => 'new-id'),
  savePage: vi.fn(),
  trashPage: vi.fn(),
  restorePage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))

vi.mock('../../src/templates/templatesRepo', () => ({ createTemplate: vi.fn(() => 't1'), TEMPLATE_TOO_LARGE: 'Template is too large.' }))

import { createTemplate } from '../../src/templates/templatesRepo'
import { useTemplatesStore } from '../../src/templates/templatesStore'
import { createPage, restorePage, savePage, trashPage } from '../../src/notes/pagesRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { PageTree, siblingDropOrder } from '../../src/notes/PageTree'
import { useNoteFocus } from '../../src/notes/noteFocus'
import { setLiveTitle, useLiveTitles } from '../../src/notes/liveTitles'
import { useToastStore } from '../../src/ui/toast'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id.toUpperCase(), content: '', parentId: null, order: 1000,
  updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

const fixture: Page[] = [
  page('a', { title: 'Alpha', order: 1000 }),
  page('b', { title: 'Beta', order: 2000 }),
  page('a1', { title: 'Alpha child', parentId: 'a', order: 1000 }),
  page('a2', { title: 'Alpha child two', parentId: 'a', order: 2000 }),
  page('a1x', { title: 'Grandchild', parentId: 'a1', order: 1000 }),
  page('gone', { title: 'Gone', deletedAt: 5 }),
]

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function renderTree(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<><PageTree /><Where /></>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  online.value = true
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: fixture })
  useTemplatesStore.setState({ uid: 'u1' })
})
afterEach(cleanup)

describe('PageTree', () => {
  it('renders nested titles, not trashed ones', () => {
    renderTree()
    for (const t of ['Alpha', 'Beta', 'Alpha child', 'Alpha child two', 'Grandchild']) {
      expect(screen.getByRole('link', { name: t })).toBeInTheDocument()
    }
    expect(screen.queryByRole('link', { name: 'Gone' })).toBeNull()
  })

  it('titles the link, so a cut-off name shows in full on hover', () => {
    renderTree()
    expect(screen.getByRole('link', { name: 'Alpha child two' })).toHaveAttribute('title', 'Alpha child two')
  })

  it('hover-only buttons overlay the row on pointer devices instead of taking width', () => {
    renderTree()
    const group = screen.getByRole('button', { name: 'Reorder Alpha' }).parentElement!
    expect(group).toBe(screen.getByRole('button', { name: 'Add subpage to Alpha' }).parentElement)
    expect(group).toBe(screen.getByRole('button', { name: 'More actions for Alpha' }).parentElement)
    expect(group.className).toMatch(/hoverable:absolute/)
    expect(group.className).toMatch(/hoverable:opacity-0/)
    expect(group.className).toMatch(/hoverable:group-hover:opacity-100/)
    expect(group.className).toMatch(/hoverable:focus-within:opacity-100/)
  })

  it('shows "No notes yet." only when pages are loaded, synced and none are live', () => {
    usePagesStore.setState({ pages: [page('gone', { deletedAt: 5 })], loaded: true, serverSynced: false })
    const { unmount } = renderTree()
    expect(screen.queryByText('No notes yet.')).toBeNull()
    unmount()
    usePagesStore.setState({ serverSynced: true })
    renderTree()
    expect(screen.getByText('No notes yet.')).toBeInTheDocument()
  })

  it('shows "No notes yet." offline even if the server never answered', () => {
    online.value = false
    usePagesStore.setState({ pages: [page('gone', { deletedAt: 5 })], loaded: true, serverSynced: false })
    renderTree()
    expect(screen.getByText('No notes yet.')).toBeInTheDocument()
  })

  it('hidden row actions ignore taps until hovered, focused or their menu is open', async () => {
    renderTree()
    const group = screen.getByRole('button', { name: 'Add subpage to Alpha' }).parentElement!
    expect(group.className).toMatch(/hoverable:pointer-events-none/)
    expect(group.className).toMatch(/hoverable:group-hover:pointer-events-auto/)
    expect(group.className).toMatch(/hoverable:focus-within:pointer-events-auto/)
    expect(group.className).not.toMatch(/hoverable:pointer-events-auto/)
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha' }))
    const open = screen.getByRole('button', { name: 'More actions for Alpha' }).parentElement!
    expect(open.className).toMatch(/(^| )hoverable:pointer-events-auto/)
  })

  it('collapse hides children, expand shows them again', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'Collapse Alpha' }))
    expect(screen.queryByRole('link', { name: 'Alpha child' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Expand Alpha' }))
    expect(screen.getByRole('link', { name: 'Alpha child' })).toBeInTheDocument()
  })

  it('+ on a page creates a subpage after its last child and opens it', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'Add subpage to Alpha' }))
    expect(createPage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createPage).mock.calls[0][1]).toEqual({ parentId: 'a', order: 3000 })
    expect(screen.getByTestId('where')).toHaveTextContent('/page/new-id')
  })

  it('+ on a page without children uses the first order', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'Add subpage to Beta' }))
    expect(vi.mocked(createPage).mock.calls[0][1]).toEqual({ parentId: 'b', order: 1000 })
  })

  it('New page creates a root page after the last root', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'New page' }))
    expect(vi.mocked(createPage).mock.calls[0][1]).toEqual({ parentId: null, order: 3000 })
    expect(screen.getByTestId('where')).toHaveTextContent('/page/new-id')
  })

  it('a new page, and a new subpage, ask for the title to be focused', async () => {
    renderTree()
    useNoteFocus.setState({ pending: null })
    await userEvent.click(screen.getByRole('button', { name: 'New page' }))
    expect(useNoteFocus.getState().pending).toEqual({ id: 'new-id', target: 'title' })
    useNoteFocus.setState({ pending: null })
    await userEvent.click(screen.getByRole('button', { name: 'Add subpage to Beta' }))
    expect(useNoteFocus.getState().pending).toEqual({ id: 'new-id', target: 'title' })
  })

  it('Move to Trash calls trashPage with that id', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha child' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to Trash' }))
    expect(trashPage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(trashPage).mock.calls[0][1]).toBe(fixture)
    expect(vi.mocked(trashPage).mock.calls[0][2]).toBe('a1')
  })

  it('More actions > Version history opens the history screen', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha child' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Version history' }))
    expect(screen.getByTestId('where').textContent).toBe('/page/a1/history')
  })

  it('Save as template stores the page title and content', async () => {
    usePagesStore.setState({ pages: [page('a', { title: 'Alpha', content: '{"type":"doc"}' })] })
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }))
    expect(createTemplate).toHaveBeenCalledWith(expect.anything(), { name: 'Alpha', content: '{"type":"doc"}' })
  })

  it('Save as template uses the autosaver pending content when newer', async () => {
    usePagesStore.setState({ pages: [page('a', { title: 'Alpha', content: 'old' })] })
    autosaver.change('a', 'Alpha', 'newer')
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }))
    autosaver.dispose()
    expect(createTemplate).toHaveBeenCalledWith(expect.anything(), { name: 'Alpha', content: 'newer' })
  })

  it('Save as template says so in a toast, not as a line inside the tree', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }))
    expect(useToastStore.getState().message).toBe('Saved as template')
    expect(screen.queryByText('Saved as template')).toBeNull()
  })

  it('the tree shows the title being typed before it is saved, and drops it once saved', () => {
    renderTree()
    act(() => setLiveTitle('b', 'Typed now'))
    expect(screen.getByRole('link', { name: 'Typed now' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Beta' })).toBeNull()
    act(() => usePagesStore.setState({ pages: fixture.map((p) => (p.id === 'b' ? { ...p, title: 'Typed now' } : p)) }))
    expect(useLiveTitles.getState().titles.b).toBeUndefined()
  })

  it('Save as template shows the refusal when the page is too large', async () => {
    vi.mocked(createTemplate).mockReturnValueOnce('Template is too large.')
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }))
    expect(useToastStore.getState().message).toBe('Template is too large.')
  })

  it('right-click opens the same menu', async () => {
    renderTree()
    await userEvent.pointer({ keys: '[MouseRight]', target: screen.getByRole('link', { name: 'Beta' }) })
    const menu = screen.getByRole('menu')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Move to Trash' }))
    expect(vi.mocked(trashPage).mock.calls[0][2]).toBe('b')
  })

  it('Move to Trash offers Undo in a toast, which restores the note', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to Trash' }))
    const t = useToastStore.getState()
    expect(t.message).toBe('Moved to Trash')
    expect(t.action?.label).toBe('Undo')
    t.action!.run()
    expect(vi.mocked(restorePage).mock.calls[0][2]).toBe('b')
  })

  it('trashing the open page goes to the notes home', async () => {
    renderTree('/page/a1x')
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to Trash' }))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/notes$/)
  })

  it('trashing another page keeps the open one', async () => {
    renderTree('/page/b')
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Alpha' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to Trash' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/page/b')
  })
})

describe('PageTree keyboard', () => {
  it('a row is one tab stop: only the link is tabbable', () => {
    renderTree()
    for (const name of ['Reorder Alpha', 'Add subpage to Alpha', 'More actions for Alpha', 'Collapse Alpha']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('tabindex', '-1')
    }
    expect(screen.getByRole('link', { name: 'Alpha' })).not.toHaveAttribute('tabindex', '-1')
  })

  it('arrow keys move focus between the visible rows', async () => {
    renderTree()
    screen.getByRole('link', { name: 'Alpha' }).focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: 'Alpha child' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveFocus() // the last row stays
    await userEvent.keyboard('{ArrowUp}')
    expect(screen.getByRole('link', { name: 'Alpha child two' })).toHaveFocus()
  })

  it('ArrowLeft collapses and ArrowRight expands a parent row', async () => {
    renderTree()
    screen.getByRole('link', { name: 'Alpha' }).focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.queryByRole('link', { name: 'Alpha child' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Alpha' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('link', { name: 'Alpha child' })).toBeInTheDocument()
  })

  it('Shift+F10 and the Menu key open the row menu with the first item focused', async () => {
    renderTree()
    screen.getByRole('link', { name: 'Beta' }).focus()
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getByRole('menuitem', { name: 'Pin to top' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveFocus()
    await userEvent.keyboard('{ContextMenu}')
    expect(screen.getByRole('menu')).toBeInTheDocument()
  })

  it('the menu moves with arrows, Home and End, and Esc returns focus to the ... button', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    const items = screen.getAllByRole('menuitem')
    expect(items[0]).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(items[1]).toHaveFocus()
    await userEvent.keyboard('{End}')
    expect(items[items.length - 1]).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(items[0]).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    expect(items[items.length - 1]).toHaveFocus()
    await userEvent.keyboard('{Home}')
    expect(items[0]).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'More actions for Beta' })).toHaveFocus()
  })

  it('the menu can add a subpage and move a row up or down', async () => {
    renderTree()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add subpage' }))
    expect(vi.mocked(createPage).mock.calls[0][1]).toEqual({ parentId: 'b', order: 1000 })
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Beta' }))
    expect(screen.getByRole('menuitem', { name: 'Move down' })).toBeDisabled()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move up' }))
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'b', { order: 0 })
  })
})

describe('PageTree menu focus', () => {
  it('a keyboard action gives focus back to the row (A-2)', async () => {
    renderTree()
    screen.getByRole('link', { name: 'Beta' }).focus()
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move up' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveFocus()
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Pin to top' }))
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveFocus()
  })

  it('a right-click inside the open menu keeps the opener, so Esc still returns to the row (A-3)', async () => {
    renderTree()
    screen.getByRole('link', { name: 'Beta' }).focus()
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')
    fireEvent.contextMenu(screen.getByRole('menuitem', { name: 'Move up' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveFocus()
  })
})

describe('siblingDropOrder', () => {
  const sibs = [page('x', { order: 1000 }), page('y', { order: 2000 }), page('z', { order: 3000 })]

  it('moving down places the page between its new neighbours', () => {
    expect(siblingDropOrder(sibs, 'x', 'y')).toBe(2500)
  })
  it('moving to the top goes before the first', () => {
    expect(siblingDropOrder(sibs, 'z', 'x')).toBe(0)
  })
  it('moving to the end goes after the last', () => {
    expect(siblingDropOrder(sibs, 'x', 'z')).toBe(4000)
  })
  it('a drop on itself or outside the siblings writes nothing', () => {
    expect(siblingDropOrder(sibs, 'x', 'x')).toBeNull()
    expect(siblingDropOrder(sibs, 'x', 'other')).toBeNull()
  })
  it('exhausted precision writes nothing', () => {
    const tight = [page('p', { order: 1 }), page('q', { order: 1 + Number.EPSILON }), page('r', { order: 5 })]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(siblingDropOrder(tight, 'r', 'q')).toBeNull()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
