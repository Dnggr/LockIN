import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {}, auth: {} }))
vi.mock('../../src/sync/index', () => {
  const synced = { kind: 'synced' }
  return {
    syncTracker: { run: vi.fn(), notifyPending: vi.fn(), getStatus: () => synced, subscribe: () => () => {}, retry: vi.fn() },
    isOnline: () => true,
  }
})
vi.mock('../../src/notes/pagesRepo', () => ({
  createPage: vi.fn(() => 'new-id'),
  savePage: vi.fn(),
  trashPage: vi.fn(),
  restorePage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))

import { AppShell } from '../../src/layout/AppShell'
import { usePagesStore } from '../../src/notes/pagesStore'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const firstPage = () => screen.queryByRole('button', { name: 'Create your first page' })
const show = () => render(<MemoryRouter initialEntries={['/']}><AppShell /></MemoryRouter>)

beforeEach(() => usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: false }))
afterEach(cleanup)

describe('AppShell home', () => {
  it('shows no empty state before the first server snapshot', () => {
    show()
    expect(firstPage()).toBeNull()
    expect(screen.queryByText('Pick a page from the sidebar.')).toBeNull()
  })

  it('shows the empty state once the server confirmed there are no pages', () => {
    usePagesStore.setState({ serverSynced: true })
    show()
    expect(firstPage()).toBeInTheDocument()
  })

  it('cached pages are shown without waiting for the server', () => {
    usePagesStore.setState({ pages: [page('a')] })
    show()
    expect(firstPage()).toBeNull()
    expect(screen.getByText('Pick a page from the sidebar.')).toBeInTheDocument()
  })
})
