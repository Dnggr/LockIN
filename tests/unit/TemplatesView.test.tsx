import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))

import { TemplatesView } from '../../src/templates/TemplatesView'
import { useTemplatesStore } from '../../src/templates/templatesStore'
import { usePagesStore } from '../../src/notes/pagesStore'
import * as repo from '../../src/templates/templatesRepo'

const show = () =>
  render(
    <MemoryRouter initialEntries={['/templates']}>
      <Routes>
        <Route path="/templates" element={<TemplatesView />} />
        <Route path="/page/:id" element={<p>opened page</p>} />
      </Routes>
    </MemoryRouter>,
  )

let writeText: ReturnType<typeof vi.fn>
beforeEach(() => {
  localStorage.clear()
  useTemplatesStore.setState({ uid: 'u1', templates: [], loaded: true, serverSynced: true })
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: true })
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  vi.spyOn(repo, 'useTemplate').mockReturnValue('new1')
  vi.spyOn(repo, 'trashTemplate').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('TemplatesView', () => {
  it('has the heading and three tabs, OJT selected by default, one section shown', () => {
    show()
    expect(screen.getByRole('heading', { name: 'Templates' })).toBeInTheDocument()
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['OJT hours log', 'Email drafts', 'Note templates'])
    expect(screen.getByRole('tab', { name: 'OJT hours log' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { name: 'OJT hours log' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Email drafts' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Note templates' })).toBeNull()
  })

  it('has a tabpanel labelled by the selected tab, and tabs that do not wrap', async () => {
    show()
    const panel = screen.getByRole('tabpanel')
    expect(panel).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { name: 'OJT hours log' }).id)
    await userEvent.click(screen.getByRole('tab', { name: 'Email drafts' }))
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { name: 'Email drafts' }).id)
    expect(screen.getByRole('tablist')).toHaveClass('overflow-x-auto', 'overflow-y-hidden', 'no-scrollbar')
    for (const t of screen.getAllByRole('tab')) expect(t).toHaveClass('whitespace-nowrap')
  })

  it('remembers the selected tab in localStorage', async () => {
    show()
    await userEvent.click(screen.getByRole('tab', { name: 'Note templates' }))
    expect(localStorage.getItem('lockin.templates.tab')).toBe('notes')
    expect(screen.getByRole('heading', { name: 'Note templates' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'OJT hours log' })).toBeNull()
    cleanup()
    show()
    expect(screen.getByRole('tab', { name: 'Note templates' })).toHaveAttribute('aria-selected', 'true')
  })

  it('ignores an unknown stored tab', () => {
    localStorage.setItem('lockin.templates.tab', 'bogus')
    show()
    expect(screen.getByRole('tab', { name: 'OJT hours log' })).toHaveAttribute('aria-selected', 'true')
  })

  it('typing a blank updates the preview and Copy writes Subject: plus body', async () => {
    show()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Email drafts' }))
    // userEvent.setup() installs its own clipboard stub; replace it with ours.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await user.type(screen.getByLabelText('Company'), 'Acme')
    const preview = screen.getByLabelText('Preview') as HTMLTextAreaElement
    expect(preview.className).not.toContain('font-mono')
    expect(preview.value).toContain('Acme')
    expect(preview.value.startsWith('Subject: ')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toMatch(/^Subject: .*\n\n/)
    expect(writeText.mock.calls[0][0]).toContain('Acme')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('a failed clipboard write shows Copy failed for 2 s', async () => {
    show()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Email drafts' }))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(() => Promise.reject(new Error('no'))) }, configurable: true })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument()
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    await user.click(screen.getByRole('button', { name: 'Copy failed' }))
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument()
  })

  it('Use on Meeting notes creates a page and opens it', async () => {
    show()
    await userEvent.click(screen.getByRole('tab', { name: 'Note templates' }))
    const section = screen.getByRole('region', { name: 'Note templates' })
    const row = within(section).getByText('Meeting notes').closest('li') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'Use' }))
    expect(repo.useTemplate).toHaveBeenCalledTimes(1)
    expect(vi.mocked(repo.useTemplate).mock.calls[0][1].name).toBe('Meeting notes')
    expect(await screen.findByText('opened page')).toBeInTheDocument()
  })

  it('own templates can be deleted with confirm; trashed ones are hidden', async () => {
    useTemplatesStore.setState({
      templates: [
        { id: 't1', name: 'Mine', content: '', createdAt: 1, deletedAt: null },
        { id: 't2', name: 'Gone', content: '', createdAt: 1, deletedAt: 5 },
      ],
    })
    show()
    await userEvent.click(screen.getByRole('tab', { name: 'Note templates' }))
    expect(screen.queryByText('Gone')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Mine' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(vi.mocked(repo.trashTemplate).mock.calls[0][1]).toBe('t1')
  })

  it('arrow keys move between tabs, wrap, focus, and use roving tabindex', async () => {
    show()
    const tabs = () => screen.getAllByRole('tab')
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1])
    tabs()[0].focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(tabs()[2]).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tabs()[2])
    await userEvent.keyboard('{ArrowRight}')
    expect(tabs()[0]).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tabs()[0])
    await userEvent.keyboard('{End}')
    expect(document.activeElement).toBe(tabs()[2])
    await userEvent.keyboard('{Home}')
    expect(document.activeElement).toBe(tabs()[0])
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1])
  })

  it('lists own templates sorted by name, case-insensitive, ties by createdAt, after the built-ins', async () => {
    const t = (id: string, name: string, createdAt: number) => ({ id, name, createdAt, deletedAt: null }) as never
    useTemplatesStore.setState({ templates: [t('a', 'zeta', 1), t('b', 'Beta', 5), t('c', 'alpha', 2), t('d', 'beta', 3)] })
    show()
    await userEvent.click(screen.getByRole('tab', { name: 'Note templates' }))
    const names = screen.getAllByRole('listitem').map((li) => li.firstElementChild!.textContent)
    expect(names.slice(-4)).toEqual(['alpha', 'beta', 'Beta', 'zeta'])
  })

  it('tabs control the panel', () => {
    show()
    const panel = screen.getByRole('tabpanel')
    for (const t of screen.getAllByRole('tab')) expect(t).toHaveAttribute('aria-controls', panel.id)
    expect(panel.id).toBeTruthy()
  })
})
