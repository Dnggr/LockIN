import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/journal/journal', async (orig) => ({ ...(await orig<typeof import('../../src/journal/journal')>()), openJournal: vi.fn(() => 'jid') }))
vi.mock('../../src/sync/index', async (orig) => ({ ...(await orig<typeof import('../../src/sync/index')>()), isOnline: () => true }))

import { openJournal } from '../../src/journal/journal'
import { useOpenJournal } from '../../src/journal/useOpenJournal'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useNoteFocus } from '../../src/notes/noteFocus'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { useTemplatesStore } from '../../src/templates/templatesStore'

function Go() {
  const open = useOpenJournal()
  return <button onClick={() => open()}>go</button>
}
const Where = () => <p>at {useLocation().pathname}</p>
function Go2({ cancel }: { cancel: { v: boolean } }) {
  const open = useOpenJournal()
  return <button onClick={() => open(() => cancel.v)}>go</button>
}
const mount = () => render(<MemoryRouter initialEntries={['/x']}><Go /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>)
const setPages = (s: object) => usePagesStore.setState({ uid: 'u', pages: [], loaded: false, serverSynced: false, ...s })

beforeEach(() => {
  vi.mocked(openJournal).mockClear()
  vi.useRealTimers()
  usePrefsStore.setState({ loaded: true, prefs: { ...usePrefsStore.getState().prefs, journalTemplate: 'blank' } })
  useTemplatesStore.setState({ loaded: true, templates: [] })
})
afterEach(cleanup)

describe('useOpenJournal', () => {
  it('waits for the pages before deciding, then opens the note', async () => {
    setPages({ loaded: false })
    mount()
    await act(async () => { screen.getByText('go').click() })
    expect(openJournal).not.toHaveBeenCalled()
    await act(async () => { usePagesStore.setState({ loaded: true }) })
    expect(openJournal).not.toHaveBeenCalled() // online and the server has not answered yet
    await act(async () => { usePagesStore.setState({ serverSynced: true }) })
    await vi.waitFor(() => expect(openJournal).toHaveBeenCalledTimes(1))
    expect(screen.getByText('at /page/jid')).toBeTruthy()
  })
  it('asks for the journal body to be focused', async () => {
    setPages({ loaded: true, serverSynced: true })
    useNoteFocus.setState({ pending: null })
    mount()
    await act(async () => { screen.getByText('go').click() })
    await vi.waitFor(() => expect(useNoteFocus.getState().pending).toEqual({ id: 'jid', target: 'body' }))
  })
  it('gives the template content as raw text', async () => {
    setPages({ loaded: true, serverSynced: true })
    usePrefsStore.setState({ prefs: { ...usePrefsStore.getState().prefs, journalTemplate: 't1' } })
    useTemplatesStore.setState({ loaded: true, templates: [{ id: 't1', name: 'T', content: '{"a":"[[b]]"}', createdAt: 1, deletedAt: null }] })
    mount()
    await act(async () => { screen.getByText('go').click() })
    await vi.waitFor(() => expect(vi.mocked(openJournal).mock.calls[0][3]).toBe('{"a":"[[b]]"}'))
  })

  it('does not navigate when cancelled before the wait ends', async () => {
    setPages({ loaded: false })
    const cancel = { v: false }
    render(<MemoryRouter initialEntries={['/x']}><Go2 cancel={cancel} /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>)
    await act(async () => { screen.getByText('go').click() })
    cancel.v = true
    await act(async () => { usePagesStore.setState({ loaded: true, serverSynced: true }) })
    expect(openJournal).not.toHaveBeenCalled()
    expect(screen.getByText('at /x')).toBeTruthy()
  })

  it('waits for the prefs, then uses the template they name', async () => {
    setPages({ loaded: true, serverSynced: true })
    usePrefsStore.setState({ loaded: false })
    useTemplatesStore.setState({ loaded: true, templates: [{ id: 't1', name: 'T', content: 'RAW', createdAt: 1, deletedAt: null }] })
    mount()
    await act(async () => { screen.getByText('go').click() })
    expect(openJournal).not.toHaveBeenCalled()
    await act(async () => { usePrefsStore.setState({ loaded: true, prefs: { ...usePrefsStore.getState().prefs, journalTemplate: 't1' } }) })
    await vi.waitFor(() => expect(vi.mocked(openJournal).mock.calls[0][3]).toBe('RAW'))
  })

  it('falls back after the timeout when prefs and templates never load', async () => {
    vi.useFakeTimers()
    setPages({ loaded: true, serverSynced: true })
    usePrefsStore.setState({ loaded: false })
    useTemplatesStore.setState({ loaded: false, templates: [] })
    mount()
    await act(async () => { screen.getByText('go').click() })
    expect(openJournal).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(4100) })
    await vi.waitFor(() => expect(vi.mocked(openJournal).mock.calls[0][3]).toBe(''))
  })
})
