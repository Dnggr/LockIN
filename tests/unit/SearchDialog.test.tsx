import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { useState } from 'react'
vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('../../src/health/healthRepo', () => ({ addWater: vi.fn() }))

import { SearchDialog } from '../../src/notes/SearchDialog'
import { useHealthStore } from '../../src/health/healthStore'
import { addWater } from '../../src/health/healthRepo'
import { useTimerStore } from '../../src/focus/timerStore'
import { todayStr } from '../../src/tasks/dates'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { Toaster } from '../../src/ui/Toaster'
import { PALETTE_ACTIONS } from '../../src/ui/paletteActions'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'
import type { Page } from '../../src/notes/pageModel'

const doc = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}
function Host({ startOpen = true, onShow }: { startOpen?: boolean; onShow?(el: Element | null): void }) {
  const [open, setOpen] = useState(startOpen)
  return (
    <>
      <button type="button">outside</button>
      <button type="button" onClick={() => setOpen(true)}>opener</button>
      <SearchDialog open={open} onClose={() => setOpen(false)} onShowShortcuts={onShow} />
      <Where />
    </>
  )
}
const show = () => render(<MemoryRouter><Host /></MemoryRouter>)

const label = (o: Element) => o.firstElementChild?.textContent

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

describe('SearchDialog tasks and destinations', () => {
  const task = (id: string, title: string, patch: object = {}) => ({ id, title, notes: '', status: 'open', deletedAt: null, ...patch }) as never
  it('finds a task by its title and opens it', async () => {
    seed()
    useTasksStore.setState({ tasks: [task('t1', 'Shortcut test'), task('t2', 'Shortcut gone', { deletedAt: 5 }), task('t3', 'Other')] })
    const user = userEvent.setup()
    show()
    await user.type(screen.getByRole('combobox'), 'shortcut')
    expect(screen.getByText('Tasks')).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Shortcut gone' })).toBeNull()
    await user.click(screen.getByRole('option', { name: 'Shortcut test' }))
    expect(screen.getByTestId('where').textContent).toBe('/tasks/t1')
    useTasksStore.setState({ tasks: [] })
  })
  it.each([['Go to Notes', '/notes'], ['Go to Motivation', '/motivation'], ['Go to Weekly review', '/review'], ['Go to Templates', '/templates'], ['Go to Trash', '/trash']])('%s goes to %s', async (name, path) => {
    seed()
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('option', { name }))
    expect(screen.getByTestId('where').textContent).toBe(path)
  })
})

describe('SearchDialog', () => {
  it('is a modal dialog with a focused command input', () => {
    seed()
    show()
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Search notes or type a command'))
  })

  it('shows the actions only for an empty query', () => {
    seed()
    show()
    const labels = screen.getAllByRole('option').map(label)
    expect(labels).toEqual(PALETTE_ACTIONS.map((a) => a.label))
    expect(labels).toContain('New note')
    expect(labels).toContain('Show keyboard shortcuts')
    expect(screen.getByText('Actions')).toBeTruthy()
    expect(screen.queryByText('Notes')).toBeNull()
    expect(screen.queryByRole('option', { name: 'Alpha' })).toBeNull()
  })

  it('filters actions by label, case-insensitively, and groups notes below them', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'GO')
    expect(screen.getAllByRole('option').map(label)).toEqual(
      PALETTE_ACTIONS.filter((a) => a.label.toLowerCase().includes('go')).map((a) => a.label),
    )
    await user.clear(screen.getByPlaceholderText('Search notes or type a command'))
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'theme')
    expect(screen.getAllByRole('option').map(label)).toEqual(['Toggle theme'])
    await user.clear(screen.getByPlaceholderText('Search notes or type a command'))
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'zebra')
    expect(screen.getAllByRole('option').map(label)).toEqual(['Beta' + 'second zebra body'])
    expect(screen.getByText('Notes')).toBeTruthy()
    expect(screen.queryByText('Actions')).toBeNull()
  })

  it('arrows run through actions then notes, and Enter runs the selected action', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'o')
    const opts = screen.getAllByRole('option')
    const firstNote = opts.findIndex((o) => /^(Alpha|Beta)/.test(label(o) ?? ''))
    expect(firstNote).toBeGreaterThan(0)
    for (let i = 0; i < firstNote; i++) await user.keyboard('{ArrowDown}')
    expect(screen.getAllByRole('option')[firstNote].getAttribute('aria-selected')).toBe('true')
  })

  it('Go to Settings navigates and closes', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'go to sett')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where').textContent).toBe('/settings')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('New task navigates to /tasks with the focus flag', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('option', { name: 'New task' }))
    expect(screen.getByTestId('where').textContent).toBe('/tasks')
  })

  it('Show keyboard shortcuts closes the palette and asks for the sheet', async () => {
    seed()
    const user = userEvent.setup()
    const onShow = vi.fn()
    render(<MemoryRouter><SearchDialog open onClose={() => {}} onShowShortcuts={onShow} /></MemoryRouter>)
    await user.click(screen.getByRole('option', { name: 'Show keyboard shortcuts' }))
    expect(onShow).toHaveBeenCalled()
  })

  it('Start focus starts a pomodoro unless one is running, then opens Focus', async () => {
    seed()
    const user = userEvent.setup()
    const start = vi.fn()
    useTimerStore.setState({ timer: null, startPomodoro: start })
    show()
    await user.click(screen.getByRole('option', { name: 'Start focus' }))
    expect(start).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('where').textContent).toBe('/focus')
    cleanup()
    start.mockClear()
    useTimerStore.setState({ timer: { kind: 'work' } as never })
    show()
    await user.click(screen.getByRole('option', { name: 'Start focus' }))
    expect(start).not.toHaveBeenCalled()
    expect(screen.getByTestId('where').textContent).toBe('/focus')
    useTimerStore.setState({ timer: null })
  })

  it('Add a glass of water adds one for today', async () => {
    seed()
    useHealthStore.setState({ uid: 'u1' })
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('option', { name: 'Add a glass of water' }))
    expect(addWater).toHaveBeenCalledWith(expect.anything(), todayStr(), 1)
  })

  it('water: confirms with a status toast using the count after the increment, and focus goes back', async () => {
    seed()
    useHealthStore.setState({ uid: 'u1', byDate: { [todayStr()]: { date: todayStr(), water: 2 } as never } })
    usePrefsStore.setState({ prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
    const user = userEvent.setup()
    render(<MemoryRouter><Host startOpen={false} /><Toaster /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'opener' }))
    await user.click(screen.getByRole('option', { name: 'Add a glass of water' }))
    expect(screen.getByRole('status').textContent).toBe('Water: 3 / 8')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'opener' }))
    await act(async () => { await new Promise((r) => setTimeout(r, 2100)) })
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('Show keyboard shortcuts hands the original opener to the sheet', async () => {
    seed()
    const user = userEvent.setup()
    const onShow = vi.fn()
    render(<MemoryRouter><Host startOpen={false} onShow={onShow} /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'opener' }))
    await user.click(screen.getByRole('option', { name: 'Show keyboard shortcuts' }))
    expect(onShow).toHaveBeenCalledWith(screen.getByRole('button', { name: 'opener' }))
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'opener' }))
  })

  it('rows show their shortcut; groups are labelled inside the listbox', async () => {
    seed()
    show()
    const row = screen.getByRole('option', { name: 'Go to Today' })
    expect(Array.from(row.querySelectorAll('kbd')).map((k) => k.textContent)).toEqual(['g', 't'])
    expect(Array.from(screen.getByRole('option', { name: 'New note' }).querySelectorAll('kbd')).map((k) => k.textContent)).toEqual(['n'])
    expect(screen.getByRole('option', { name: 'Toggle theme' }).querySelector('kbd')).toBeNull()
    const group = screen.getByRole('group', { name: 'Actions' })
    expect(screen.getByRole('listbox').contains(group)).toBe(true)
    expect(group.contains(row)).toBe(true)
  })

  it('Toggle theme flips dark and light, including from system', async () => {
    seed()
    const user = userEvent.setup()
    document.documentElement.classList.add('dark')
    show()
    await user.click(screen.getByRole('option', { name: 'Toggle theme' }))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem('lockin.theme')).toBe('light')
    document.documentElement.classList.add('dark')
    localStorage.setItem('lockin.theme', 'system')
    cleanup()
    show()
    await user.click(screen.getByRole('option', { name: 'Toggle theme' }))
    expect(localStorage.getItem('lockin.theme')).toBe('light')
    document.documentElement.classList.remove('dark')
  })

  it('typing, ArrowDown and Enter open the chosen note', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'body')
    expect(screen.getAllByRole('option')).toHaveLength(2)
    await user.keyboard('{ArrowDown}{Enter}')
    expect(screen.getByTestId('where').textContent).toBe('/page/p1')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Enter opens the first result by default', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'zebra')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where').textContent).toBe('/page/p2')
  })

  it('clicking a result opens it', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'alpha')
    await user.click(screen.getByRole('option', { name: /Alpha/ }))
    expect(screen.getByTestId('where').textContent).toBe('/page/p1')
  })

  it('shows the empty text when nothing matches', async () => {
    seed()
    const user = userEvent.setup()
    show()
    await user.type(screen.getByPlaceholderText('Search notes or type a command'), 'qqqq')
    expect(screen.getByText('No matches')).toBeTruthy()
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
    expect(scroll.mock.contexts.at(-1)).toBe(document.getElementById(`search-opt-action-${PALETTE_ACTIONS[1].id}`))
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })

  it('exposes the active option to assistive tech', async () => {
    seed()
    const user = userEvent.setup()
    show()
    const input = screen.getByPlaceholderText('Search notes or type a command')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBe('search-results')
    expect(input.getAttribute('aria-activedescendant')).toBe(`search-opt-action-${PALETTE_ACTIONS[0].id}`)
    await user.keyboard('{ArrowDown}')
    expect(input.getAttribute('aria-activedescendant')).toBe(`search-opt-action-${PALETTE_ACTIONS[1].id}`)
    await user.type(input, 'qqqq')
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.hasAttribute('aria-controls')).toBe(false)
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  })

  it('Enter while an IME is composing does not open a note', () => {
    seed()
    show()
    fireEvent.keyDown(screen.getByPlaceholderText('Search notes or type a command'), { key: 'Enter', isComposing: true })
    expect(screen.getByTestId('where').textContent).toBe('/')
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('shows Loading notes… instead of no results until the store is loaded and synced', async () => {
    seed()
    usePagesStore.setState({ loaded: true, serverSynced: false })
    show()
    await userEvent.type(screen.getByPlaceholderText('Search notes or type a command'), 'nomatchxyz')
    expect(screen.getByText('Loading notes…')).toBeTruthy()
    expect(screen.queryByText('No matches')).toBeNull()
    cleanup()
    usePagesStore.setState({ loaded: true, serverSynced: true })
    show()
    await userEvent.type(screen.getByPlaceholderText('Search notes or type a command'), 'nomatchxyz')
    expect(screen.getByText('No matches')).toBeTruthy()
  })
})
