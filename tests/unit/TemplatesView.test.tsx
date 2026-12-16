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
  it('has the section headings', () => {
    show()
    for (const h of ['Templates', 'OJT hours log', 'Email drafts', 'Note templates'])
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument()
  })

  it('typing a blank updates the preview and Copy writes Subject: plus body', async () => {
    show()
    const user = userEvent.setup()
    // userEvent.setup() installs its own clipboard stub; replace it with ours.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await user.type(screen.getByLabelText('Company'), 'Acme')
    const preview = screen.getByLabelText('Preview') as HTMLTextAreaElement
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
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(() => Promise.reject(new Error('no'))) }, configurable: true })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument()
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    await user.click(screen.getByRole('button', { name: 'Copy failed' }))
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument()
  })

  it('Use on Meeting notes creates a page and opens it', async () => {
    show()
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
    expect(screen.queryByText('Gone')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Mine' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(vi.mocked(repo.trashTemplate).mock.calls[0][1]).toBe('t1')
  })
})
