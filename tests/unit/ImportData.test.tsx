import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImportError, type Found, type RestoreResult } from '../../src/account/importTypes'

const readImport = vi.fn()
const restoreBackup = vi.fn()
const importMarkdown = vi.fn()
const ctx = { db: {}, uid: 'u1', run: () => {} }
const net = { online: true }
const platform = { value: 'web' }
vi.mock('../../src/platform', () => ({ getPlatform: () => platform.value }))
vi.mock('../../src/sync/index', () => ({ isOnline: () => net.online }))
vi.mock('../../src/account/readImport', () => ({ readImport: (...a: unknown[]) => readImport(...a) }))
vi.mock('../../src/account/restoreBackup', () => ({ restoreBackup: (...a: unknown[]) => restoreBackup(...a) }))
vi.mock('../../src/account/importNotes', () => ({ importMarkdown: (...a: unknown[]) => importMarkdown(...a) }))
vi.mock('../../src/notes/pagesStore', () => ({ usePagesStore: { getState: () => ({ ctx: () => ctx }) } }))

import { ImportData } from '../../src/account/ImportData'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
beforeEach(() => {
  readImport.mockReset()
  restoreBackup.mockReset()
  importMarkdown.mockReset()
  net.online = true
  platform.value = 'web'
})

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const backup = (notes = 42, tasks = 10, other = 7, skipped = 0): Found => ({ kind: 'backup', data: {}, counts: { notes, tasks, other }, skipped })
const markdown = (n: number, skipped = 0): Found => ({ kind: 'markdown', files: Array.from({ length: n }, (_, i) => ({ path: `${i}.md`, text: 'x' })), pictures: new Map(), skipped })
const result = (notes = 0, tasks = 0, other = 0, existing = 0, inTrash = 0, failed = 0): RestoreResult => ({ added: { notes, tasks, other }, existing, inTrash, failed })

const show = (strict = false) => {
  const tree = <MemoryRouter><ImportData /></MemoryRouter>
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}
const input = () => screen.getByLabelText<HTMLInputElement>('Files to import')
const file = new File(['x'], 'a.md')
const choose = () => userEvent.upload(input(), file)
const button = (name: string) => screen.getByRole('button', { name })

it('the Import button opens the file input, which is out of the tab order', async () => {
  show()
  expect(screen.getByText('Restore a LockIN export, or add Markdown and text files as notes.')).toBeInTheDocument()
  expect(input()).toHaveAttribute('type', 'file')
  expect(input()).toHaveAttribute('accept', '.zip,.json,.md,.markdown,.txt,.png,.jpg,.jpeg,.webp,.gif')
  expect(input().multiple).toBe(true)
  expect(input()).toHaveAttribute('tabindex', '-1')
  const click = vi.spyOn(input(), 'click')
  await userEvent.tab()
  expect(button('Import')).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(click).toHaveBeenCalledTimes(1)
})

it('gives Android no accept list: its picker would hide .md files', () => {
  platform.value = 'android'
  show()
  expect(input()).not.toHaveAttribute('accept')
})

const goOnline = (online: boolean) => act(() => {
  net.online = online
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
})

it('says it is waiting for internet while a restore is offline, then removes the listeners', async () => {
  const added = vi.spyOn(window, 'addEventListener')
  const removed = vi.spyOn(window, 'removeEventListener')
  const run = deferred<RestoreResult>()
  restoreBackup.mockReturnValue(run.promise)
  readImport.mockResolvedValue(backup())
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  await vi.waitFor(() => expect(restoreBackup).toHaveBeenCalled())
  act(() => restoreBackup.mock.calls[0][2](120, 400))
  goOnline(false)
  expect(screen.getByRole('status').textContent).toBe('Waiting for internet… 120 of 400')
  goOnline(true)
  expect(screen.getByRole('status').textContent).toBe('Restoring… 120 of 400')
  await act(async () => run.resolve(result(1)))
  for (const type of ['online', 'offline']) {
    const listeners = added.mock.calls.filter((c) => c[0] === type).map((c) => c[1])
    expect(listeners.length).toBeGreaterThan(0)
    for (const l of listeners) expect(removed).toHaveBeenCalledWith(type, l)
  }
})

it('starts a restore as waiting when already offline, and removes the listeners on unmount', async () => {
  net.online = false
  const removed = vi.spyOn(window, 'removeEventListener')
  restoreBackup.mockReturnValue(new Promise(() => {}))
  readImport.mockResolvedValue(backup())
  const { unmount } = show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  expect(screen.getByRole('status').textContent).toBe('Waiting for internet…')
  unmount()
  expect(removed.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['online', 'offline']))
})

it('shows progress while adding notes, offline too, with the buttons disabled', async () => {
  net.online = false
  const run = deferred<{ added: number; failed: number; openId: string }>()
  importMarkdown.mockReturnValue(run.promise)
  readImport.mockResolvedValue(markdown(3))
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Add notes' }))
  await vi.waitFor(() => expect(importMarkdown).toHaveBeenCalledWith(ctx, expect.any(Array), expect.any(Function), new Map()))
  for (const name of ['Add notes', 'Cancel', 'Import']) expect(button(name)).toBeDisabled()
  expect(screen.getByRole('status').textContent).toBe('Adding…')
  act(() => importMarkdown.mock.calls[0][2](12, 40))
  expect(screen.getByRole('status').textContent).toBe('Adding… 12 of 40')
  await act(async () => run.resolve({ added: 3, failed: 0, openId: 'p1' }))
  expect(screen.getByRole('status')).toHaveTextContent('Added 3 notes.')
  expect(button('Import')).toBeEnabled()
})

it('passes every chosen file and clears the input so the same one can be picked again', async () => {
  readImport.mockResolvedValue(markdown(2))
  show()
  const other = new File(['y'], 'b.txt')
  const cleared = vi.fn()
  Object.defineProperty(input(), 'value', { configurable: true, get: () => '', set: cleared })
  fireEvent.change(input(), { target: { files: [file, other] } })
  await screen.findByRole('heading', { name: 'Add 2 files as notes?' })
  expect(readImport).toHaveBeenCalledWith([file, other])
  expect(cleared).toHaveBeenCalledWith('')
})

it('shows Reading… and allows no second choice meanwhile', async () => {
  const read = deferred<Found>()
  readImport.mockReturnValue(read.promise)
  show()
  await choose()
  expect(button('Reading…')).toBeDisabled()
  fireEvent.change(input(), { target: { files: [file] } })
  await vi.waitFor(() => expect(readImport).toHaveBeenCalled())
  await act(async () => read.resolve(markdown(1)))
  expect(readImport).toHaveBeenCalledTimes(1)
  expect(button('Import')).toBeEnabled()
})

it('describes a backup, focuses the heading, writes nothing, and Cancel closes it', async () => {
  readImport.mockResolvedValue(backup())
  show()
  await choose()
  expect(await screen.findByRole('heading', { name: 'Restore this backup?' })).toHaveFocus()
  expect(screen.getByText('It has 42 notes, 10 tasks and 7 other items. Only what is missing here is added. Nothing here is overwritten or deleted.')).toBeInTheDocument()
  expect(screen.queryByText(/left out/)).not.toBeInTheDocument()
  expect(button('Restore')).toBeEnabled()
  expect(restoreBackup).not.toHaveBeenCalled()
  await userEvent.click(button('Cancel'))
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  expect(button('Import')).toHaveFocus()
  expect(restoreBackup).not.toHaveBeenCalled()
})

it.each<[Found, string]>([
  [backup(1, 1, 1), 'It has 1 note, 1 task and 1 other item.'],
  [backup(2, 0, 3), 'It has 2 notes and 3 other items.'],
  [backup(0, 5, 0), 'It has 5 tasks.'],
])('counts a backup: %#', async (found, text) => {
  readImport.mockResolvedValue(found)
  show()
  await choose()
  expect(await screen.findByText(new RegExp(`^${text}`))).toBeInTheDocument()
})

it.each<[Found, string]>([
  [backup(1, 0, 0, 2), '2 damaged items are left out.'],
  [backup(1, 0, 0, 1), '1 damaged item is left out.'],
  [markdown(2, 2), '2 files that are not notes are left out.'],
  [markdown(2, 1), '1 file that is not a note is left out.'],
])('says what is left out: %#', async (found, text) => {
  readImport.mockResolvedValue(found)
  show()
  await choose()
  expect(await screen.findByText(text)).toBeInTheDocument()
})

it.each([[0, 30], [23, 30]])('offers to add several notes under the local date (at %i:%i)', async (h, m) => {
  vi.setSystemTime(new Date(2026, 11, 22, h, m))
  readImport.mockResolvedValue(markdown(3))
  show()
  await choose()
  expect(await screen.findByRole('heading', { name: 'Add 3 files as notes?' })).toHaveFocus()
  expect(screen.getByText('They are added as new notes under “Imported 2026-12-22”.')).toBeInTheDocument()
  expect(button('Add notes')).toBeEnabled()
  expect(button('Cancel')).toBeEnabled()
  expect(importMarkdown).not.toHaveBeenCalled()
})

it('offers to add one note, then links to it', async () => {
  readImport.mockResolvedValue(markdown(1))
  importMarkdown.mockResolvedValue({ added: 1, failed: 0, openId: 'p1' })
  show()
  await choose()
  expect(await screen.findByRole('heading', { name: 'Add this file as a note?' })).toBeInTheDocument()
  expect(screen.getByText('It is added as a new note.')).toBeInTheDocument()
  await userEvent.click(button('Add note'))
  expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href', '/page/p1')
  expect(screen.getByRole('status')).toHaveTextContent('Added 1 note.')
  expect(importMarkdown).toHaveBeenCalledWith(ctx, [{ path: '0.md', text: 'x' }], expect.any(Function), new Map())
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  expect(button('Import')).toHaveFocus()
})

it.each<[number, number, string | null, string]>([
  [3, 0, 'p1', 'Added 3 notes. Open'],
  [2, 1, 'p1', 'Added 2 notes. 1 could not be added. Open'],
  [0, 2, null, '2 could not be added.'],
  [0, 2, 'p1', '2 could not be added.'],
])('reports added notes: %i added, %i failed', async (added, failed, openId, text) => {
  readImport.mockResolvedValue(markdown(3))
  importMarkdown.mockResolvedValue({ added, failed, openId })
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Add notes' }))
  await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe(text))
  expect(screen.queryAllByRole('link')).toHaveLength(openId && added ? 1 : 0)
})

it('shows progress while restoring, with the buttons disabled', async () => {
  const run = deferred<RestoreResult>()
  restoreBackup.mockReturnValue(run.promise)
  readImport.mockResolvedValue(backup())
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  await vi.waitFor(() => expect(restoreBackup).toHaveBeenCalledWith(ctx, {}, expect.any(Function)))
  for (const name of ['Restore', 'Cancel', 'Import']) expect(button(name)).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('Restoring…')
  act(() => restoreBackup.mock.calls[0][2](120, 400))
  expect(screen.getByRole('status')).toHaveTextContent('Restoring… 120 of 400')
  fireEvent.change(input(), { target: { files: [file] } })
  await act(async () => run.resolve(result(1)))
  expect(readImport).toHaveBeenCalledTimes(1)
  expect(button('Import')).toBeEnabled()
})

it.each<[RestoreResult, string]>([
  [result(40, 10, 7, 5, 2), 'Added 40 notes, 10 tasks and 7 other items. 5 were already here. 2 of them are in Trash: restore them there.'],
  [result(1, 1, 1, 1, 1, 1), 'Added 1 note, 1 task and 1 other item. 1 was already here. It is in Trash: restore it there. 1 could not be added.'],
  [result(0, 2, 0, 3, 1), 'Added 2 tasks. 3 were already here. 1 of them is in Trash: restore it there.'],
  [result(2), 'Added 2 notes.'],
  [result(0, 0, 0, 9), 'Everything in this backup is already here.'],
  [result(0, 0, 0, 9, 2), 'Everything in this backup is already here. 2 of them are in Trash: restore them there.'],
  [result(0, 0, 0, 4, 0, 2), 'Nothing was added. 4 were already here. 2 could not be added.'],
  [result(0, 0, 0, 0, 0, 2), 'Nothing was added. 2 could not be added.'],
])('reports a restore: %#', async (done, text) => {
  readImport.mockResolvedValue(backup())
  restoreBackup.mockResolvedValue(done)
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe(text))
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
})

const OTHER = 'The import stopped. What was already added is safe: import the same file again to finish.'

it.each<[unknown, string]>([
  [new ImportError('unreadable'), 'LockIN could not read this file. Choose a LockIN export, or Markdown or text files.'],
  [new ImportError('too-large'), 'This is too large to import at once.'],
  [new ImportError('empty'), 'There is nothing to import in this file.'],
  [new Error('boom'), 'Could not read this file. Try again.'],
])('shows a read error: %s', async (error, text) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  readImport.mockRejectedValue(error)
  show()
  await choose()
  expect(await screen.findByRole('alert')).toHaveTextContent(text)
  expect(button('Import')).toBeEnabled()
})

it.each<[unknown, string]>([
  [new ImportError('offline'), 'You are offline. Restoring a backup needs internet.'],
  [new Error('boom'), OTHER],
])('keeps the box after a failed restore, to try again: %s', async (error, text) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  readImport.mockResolvedValue(backup())
  restoreBackup.mockRejectedValueOnce(error).mockResolvedValueOnce(result(1))
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(text)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  await userEvent.click(button('Restore'))
  await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Added 1 note.'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps the box when adding notes fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  readImport.mockResolvedValue(markdown(2))
  importMarkdown.mockRejectedValue(new Error('boom'))
  show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Add notes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not add the notes. Try again.')
  expect(button('Add notes')).toBeEnabled()
})

it.each(['resolves', 'rejects'])('stays quiet when unmounted while reading, and the read %s', async (how) => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const read = deferred<Found>()
  readImport.mockReturnValue(read.promise)
  const { unmount } = show()
  await choose()
  await vi.waitFor(() => expect(readImport).toHaveBeenCalled())
  unmount()
  await act(async () => (how === 'resolves' ? read.resolve(backup()) : read.reject(new ImportError('empty'))))
  expect(errors).not.toHaveBeenCalled()
})

it('stays quiet when unmounted while restoring', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const run = deferred<RestoreResult>()
  restoreBackup.mockReturnValue(run.promise)
  readImport.mockResolvedValue(backup())
  const { unmount } = show()
  await choose()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  await vi.waitFor(() => expect(restoreBackup).toHaveBeenCalled())
  unmount()
  await act(async () => {
    restoreBackup.mock.calls[0][2](1, 2)
    run.resolve(result(1))
  })
  expect(errors).not.toHaveBeenCalled()
})

it('works under StrictMode', async () => {
  readImport.mockResolvedValue(backup())
  restoreBackup.mockResolvedValue(result(1))
  show(true)
  await choose()
  expect(await screen.findByRole('heading', { name: 'Restore this backup?' })).toHaveFocus()
  await userEvent.click(button('Restore'))
  await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Added 1 note.'))
  expect(restoreBackup).toHaveBeenCalledTimes(1)
})

it('says that pictures come along, and how many could not be read', async () => {
  show()
  readImport.mockResolvedValue({ ...markdown(2), pictures: new Map([['a.png', new Uint8Array(1)]]) } as Found)
  importMarkdown.mockResolvedValue({ added: 3, failed: 0, picturesFailed: 1, openId: 'top' })
  await choose()
  expect(await screen.findByText('The pictures they show are added too.')).toBeInTheDocument()
  await userEvent.click(button('Add notes'))
  expect(await screen.findByText(/Added 3 notes\. 1 picture could not be read\./)).toBeInTheDocument()
})
