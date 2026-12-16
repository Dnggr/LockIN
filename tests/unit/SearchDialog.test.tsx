import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { useState } from 'react'
vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))

import { SearchDialog } from '../../src/notes/SearchDialog'
import { usePagesStore } from '../../src/notes/pagesStore'
import type { Page } from '../../src/notes/pageModel'

const doc = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}
function Host({ startOpen = true }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  return (
    <>
      <button type="button">outside</button>
      <button type="button" onClick={() => setOpen(true)}>opener</button>
      <SearchDialog open={open} onClose={() => setOpen(false)} />
      <Where />
    </>
  )
}
const show = () => render(<MemoryRouter><Host /></MemoryRouter>)

afterEach(cleanup)

function seed() {
  usePagesStore.setState({
    loaded: true, serverSynced: true,
    pages: [
      page('p1', { title: 'Alpha', content: doc('first body'), updatedAt: 1 }),
      page('p2', { title: 'Beta', content: doc('second zebra body'), updatedAt: 2 }),
      page('p3', { title: 'Gone', content: doc('zebra'), updatedAt: 3, deletedAt: 9 }),
    ],
  })
}

describe('SearchDialog', () => {
  it('is a modal dialog with a focused Search notes input', () => {
    seed()
    show()
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Search notes'))
  })

  it('shows recent notes for an empty query, newest first', () => {
    seed()
    show()
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Beta', 'Alpha'])
  })

  it('typing, ArrowDown and Enter open the chosen note', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes'), 'body')
    expect(screen.getAllByRole('option')).toHaveLength(2)
    await user.keyboard('{ArrowDown}{Enter}')
    expect(screen.getByTestId('where').textContent).toBe('/page/p1')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Enter opens the first result by default', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes'), 'zebra')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where').textContent).toBe('/page/p2')
  })

  it('clicking a result opens it', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('option', { name: /Alpha/ }))
    expect(screen.getByTestId('where').textContent).toBe('/page/p1')
  })

  it('shows the empty text when nothing matches', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes'), 'qqqq')
    expect(screen.getByText('No matching notes')).toBeTruthy()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('Esc closes and focus returns to the opener', async () => {
    seed()
    const user = userEvent.setup()
    render(<MemoryRouter><Host startOpen={false} /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'opener' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'opener' }))
  })

  it('scrolls the active option into view on ArrowDown', async () => {
    seed()
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const user = userEvent.setup()
    show()
    scroll.mockClear()
    await user.keyboard('{ArrowDown}')
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scroll.mock.contexts.at(-1)).toBe(document.getElementById('search-opt-p1'))
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })

  it('exposes the active option to assistive tech', async () => {
    seed()
    const user = userEvent.setup()
    show()
    const input = screen.getByPlaceholderText('Search notes')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBe('search-results')
    expect(input.getAttribute('aria-activedescendant')).toBe('search-opt-p2')
    await user.keyboard('{ArrowDown}')
    expect(input.getAttribute('aria-activedescendant')).toBe('search-opt-p1')
    await user.type(input, 'qqqq')
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.hasAttribute('aria-controls')).toBe(false)
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  })

  it('Enter while an IME is composing does not open a note', () => {
    seed()
    show()
    fireEvent.keyDown(screen.getByPlaceholderText('Search notes'), { key: 'Enter', isComposing: true })
    expect(screen.getByTestId('where').textContent).toBe('/')
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('shows Loading notes… instead of no results until the store is loaded and synced', async () => {
    seed()
    usePagesStore.setState({ loaded: true, serverSynced: false })
    show()
    await userEvent.type(screen.getByPlaceholderText('Search notes'), 'nomatchxyz')
    expect(screen.getByText('Loading notes…')).toBeTruthy()
    expect(screen.queryByText('No matching notes')).toBeNull()
    cleanup()
    usePagesStore.setState({ loaded: true, serverSynced: true })
    show()
    await userEvent.type(screen.getByPlaceholderText('Search notes'), 'nomatchxyz')
    expect(screen.getByText('No matching notes')).toBeTruthy()
  })
})
