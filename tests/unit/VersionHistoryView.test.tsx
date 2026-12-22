import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() } }))
vi.mock('../../src/notes/pagesRepo', () => ({ savePage: vi.fn() }))
vi.mock('../../src/notes/versionsRepo', () => ({ listVersions: vi.fn(), saveVersion: vi.fn() }))
vi.mock('../../src/platform', () => ({ getDeviceName: () => 'This laptop' }))

import { savePage } from '../../src/notes/pagesRepo'
import { listVersions, saveVersion, type Version } from '../../src/notes/versionsRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { VersionHistoryView } from '../../src/notes/VersionHistoryView'

const doc = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const at = (h: number, m: number) => new Date(2026, 11, 16, h, m).getTime()
const versions: Version[] = [
  { id: 'v2', content: doc('newer text'), savedAt: at(15, 5), deviceName: 'Laptop' },
  { id: 'v1', content: doc('older text'), savedAt: at(9, 30), deviceName: 'Phone' },
]

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function renderView() {
  return render(
    <MemoryRouter initialEntries={['/page/p1/history']}>
      <Routes>
        <Route path="/page/:id/history" element={<VersionHistoryView />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listVersions).mockResolvedValue(versions)
  usePagesStore.setState({
    uid: 'u1', loaded: true, serverSynced: true,
    pages: ['p1', 'p2'].map((id) => ({ id, title: 'Note', content: doc('current text'), parentId: null, order: 1, updatedAt: 0, syncedAt: null, deletedAt: null })),
  })
})
afterEach(() => { autosaver.dispose(); cleanup() })

describe('VersionHistoryView', () => {
  it('lists copies with device and time labels, newest first', async () => {
    renderView()
    expect(screen.getByText('Loading…')).toBeTruthy()
    const items = await screen.findAllByRole('button', { name: /·/ })
    expect(items.map((b) => b.textContent)).toEqual(['Laptop · Dec 16, 3:05 PM Changed: newer text', 'Phone · Dec 16, 9:30 AM older text'])
  })

  it('a saved version with a note link shows the current title of its target', async () => {
    const link = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'see ' }, { type: 'noteLink', attrs: { pageId: 'p2' } }] }] })
    vi.mocked(listVersions).mockResolvedValue([{ id: 'v3', content: link, savedAt: at(16, 0), deviceName: 'Laptop' }])
    usePagesStore.setState({ pages: ['p1', 'p2'].map((id) => ({ id, title: id === 'p2' ? 'Target now' : 'Note', content: doc('x'), parentId: null, order: 1, updatedAt: 0, syncedAt: null, deletedAt: null })) })
    renderView()
    expect(await screen.findByText('Target now')).toBeTruthy()
  })

  it('note links in the preview are inert: not links, not focusable', async () => {
    const link = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'noteLink', attrs: { pageId: 'p2' } }] }] })
    vi.mocked(listVersions).mockResolvedValue([{ id: 'v3', content: link, savedAt: at(16, 0), deviceName: 'Laptop' }])
    usePagesStore.setState({ pages: ['p1', 'p2'].map((id) => ({ id, title: id === 'p2' ? 'Target now' : 'Note', content: doc('x'), parentId: null, order: 1, updatedAt: 0, syncedAt: null, deletedAt: null })) })
    renderView()
    const shown = await screen.findByText('Target now')
    expect(screen.queryByRole('link', { name: 'Target now' })).toBeNull()
    expect(shown).not.toHaveAttribute('href')
    expect(shown).not.toHaveAttribute('tabindex')
    expect(shown.closest('a')).toBeNull()
  })

  it('selecting an entry shows its text', async () => {
    renderView()
    expect(await screen.findByText('newer text')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /^Phone · Dec 16, 9:30 AM/ }))
    // The entry's summary line also reads "older text", so look for the preview paragraph.
    expect(await screen.findByText('older text', { selector: 'p' })).toBeTruthy()
  })

  it('each entry shows its own summary line under its label', async () => {
    renderView()
    const laptop = await screen.findByRole('button', { name: /^Laptop · Dec 16, 3:05 PM/ })
    const phone = screen.getByRole('button', { name: /^Phone · Dec 16, 9:30 AM/ })
    expect(laptop.textContent).toBe('Laptop · Dec 16, 3:05 PM Changed: newer text')
    expect(phone.textContent).toBe('Phone · Dec 16, 9:30 AM older text')
    expect(laptop.textContent).not.toBe(phone.textContent)
  })

  it('Cancel on the confirm writes nothing', async () => {
    renderView()
    await screen.findByText('newer text')
    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    expect(screen.getByText('Replace the current text with this version?')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(saveVersion).not.toHaveBeenCalled()
    expect(savePage).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Restore this version' })).toBeTruthy()
  })

  it('Confirm saves the current text as a copy, then writes the chosen version, then navigates', async () => {
    renderView()
    await screen.findByText('newer text')
    await userEvent.click(screen.getByRole('button', { name: /^Phone · Dec 16, 9:30 AM/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(saveVersion).toHaveBeenCalledWith(expect.anything(), 'p1', doc('current text'), 'This laptop')
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'p1', { content: doc('older text') })
    expect(vi.mocked(saveVersion).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(savePage).mock.invocationCallOrder[0])
    expect(screen.getByTestId('where').textContent).toBe('/page/p1')
  })

  it('keeps unsaved typing as the copy', async () => {
    autosaver.change('p1', 'Note', doc('typed just now'))
    renderView()
    await screen.findByText('newer text')
    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(saveVersion).toHaveBeenCalledWith(expect.anything(), 'p1', doc('typed just now'), 'This laptop')
  })

  it('shows the empty text when there are no copies or the read fails', async () => {
    vi.mocked(listVersions).mockResolvedValue([])
    const { unmount } = renderView()
    const text = 'No saved versions yet. A copy is saved each time you close the note after editing.'
    expect(await screen.findByText(text)).toBeTruthy()
    unmount()
    vi.mocked(listVersions).mockRejectedValue(new Error('offline'))
    renderView()
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('unknown note, once loaded and synced: says so, links to notes, shows no list', async () => {
    usePagesStore.setState({ pages: [] })
    renderView()
    expect(await screen.findByText('This note no longer exists.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back to notes' }).getAttribute('href')).toBe('/notes')
    expect(screen.queryByRole('link', { name: 'Back to note' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Saved versions' })).toBeNull()
  })

  it('does not call a note missing before the store is synced', async () => {
    usePagesStore.setState({ pages: [], serverSynced: false })
    renderView()
    await screen.findByText('newer text')
    expect(screen.queryByText('This note no longer exists.')).toBeNull()
  })

  it('restore skips the before-copy when the current text equals the newest copy', async () => {
    usePagesStore.setState({
      pages: [{ id: 'p1', title: 'Note', content: doc('newer text'), parentId: null, order: 1, updatedAt: 0, syncedAt: null, deletedAt: null }],
    })
    renderView()
    await screen.findByText('newer text')
    await userEvent.click(screen.getByRole('button', { name: /^Phone · Dec 16, 9:30 AM/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(saveVersion).not.toHaveBeenCalled()
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'p1', { content: doc('older text') })
  })

  it('a trashed note shows the no-longer-exists state and does not load versions', async () => {
    usePagesStore.setState({
      pages: [{ id: 'p1', title: 'Note', content: doc('x'), parentId: null, order: 1, updatedAt: 0, syncedAt: null, deletedAt: 5 }],
    })
    renderView()
    expect(await screen.findByText('This note no longer exists.')).toBeTruthy()
    expect(listVersions).not.toHaveBeenCalled()
  })

  it('restore skips the before-copy when unsaved typing equals the newest copy', async () => {
    autosaver.change('p1', 'Note', doc('newer text'))
    renderView()
    await screen.findByText('newer text')
    await userEvent.click(screen.getByRole('button', { name: /^Phone · Dec 16, 9:30 AM/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(saveVersion).not.toHaveBeenCalled()
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'p1', { content: doc('older text') })
  })

  it('restore still saves the before-copy when the current text differs from the newest copy', async () => {
    renderView()
    await screen.findByText('newer text')
    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(saveVersion).toHaveBeenCalledWith(expect.anything(), 'p1', doc('current text'), 'This laptop')
  })

  it('opening another note\'s history drops the old list and preview before the new load resolves', async () => {
    const pending: { resolve: (v: Version[]) => void } = { resolve: () => {} }
    const { container } = render(
      <MemoryRouter initialEntries={['/page/p1/history']}>
        <Routes>
          <Route path="/page/:id/history" element={<VersionHistoryView />} />
        </Routes>
        <GoTo to="/page/p2/history" />
      </MemoryRouter>,
    )
    expect(await screen.findByText('newer text')).toBeTruthy()
    vi.mocked(listVersions).mockReturnValueOnce(new Promise<Version[]>((r) => { pending.resolve = r }))
    await userEvent.click(screen.getByRole('button', { name: 'go' }))
    expect(screen.getByText('Loading…')).toBeTruthy()
    expect(screen.queryByText('newer text')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Restore this version' })).toBeNull()
    expect(container.textContent).not.toContain('Laptop')
    pending.resolve([{ id: 'x', content: doc('b text'), savedAt: at(8, 0), deviceName: 'Tablet' }])
    expect(await screen.findByText('b text', { selector: 'p' })).toBeTruthy()
  })
})

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(to)}>go</button>
}
