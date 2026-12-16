import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const buildExport = vi.fn()
const deleteAccount = vi.fn()
vi.mock('../../src/account/exportData', () => ({ buildExport: (...a: unknown[]) => buildExport(...a) }))
vi.mock('../../src/account/deleteAccount', () => ({ deleteAccount: (...a: unknown[]) => deleteAccount(...a) }))
vi.mock('../../src/firebase/app', () => ({ auth: { currentUser: { uid: 'u1' } }, db: {} }))
vi.mock('firebase/firestore', () => ({ waitForPendingWrites: vi.fn() }))
vi.mock('firebase/auth', () => ({ getIdTokenResult: vi.fn(), deleteUser: vi.fn(async () => { order.push('deleteUser') }) }))
vi.mock('../../src/auth/authService', () => ({ signOutAndClear: vi.fn() }))
const order: string[] = []
vi.mock('../../src/auth/authHealth', () => ({
  beginDeliberateSignOut: () => { order.push('mark') },
  cancelDeliberateSignOut: () => { order.push('cancel') },
}))
vi.mock('../../src/sync/index', () => ({ isOnline: () => true, flushAll: vi.fn(), syncTracker: { run: (op: () => unknown) => op() } }))
vi.mock('../../src/notes/pagesStore', () => ({
  usePagesStore: { getState: () => ({ ctx: () => ({ db: {}, uid: 'u1', run: () => {} }) }) },
}))

import { YourData } from '../../src/account/YourData'

afterEach(cleanup)
beforeEach(() => {
  buildExport.mockReset()
  deleteAccount.mockReset()
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
})

it('shows Preparing… while exporting, then downloads the zip', async () => {
  let resolve!: (b: Uint8Array) => void
  buildExport.mockReturnValue(new Promise<Uint8Array>((r) => (resolve = r)))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<YourData />)
  expect(screen.getByRole('heading', { name: 'Your data' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Export my data' }))
  expect(screen.getByRole('button', { name: 'Preparing…' })).toBeDisabled()
  await act(async () => resolve(new Uint8Array([1])))
  expect(screen.getByRole('button', { name: 'Export my data' })).toBeEnabled()
  expect(click).toHaveBeenCalled()
  await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x'))
  click.mockRestore()
})

it('delete button is enabled only when the field reads exactly DELETE', async () => {
  render(<YourData />)
  expect(screen.getByText('Delete account')).toBeInTheDocument()
  expect(
    screen.getByText('This deletes all your notes, tasks and logs from the cloud and this device. It cannot be undone.'),
  ).toBeInTheDocument()
  const btn = screen.getByRole('button', { name: 'Delete my account' })
  const field = screen.getByLabelText('Type DELETE to confirm')
  expect(btn).toBeDisabled()
  await userEvent.type(field, 'delete')
  expect(btn).toBeDisabled()
  await userEvent.clear(field)
  await userEvent.type(field, 'DELETE')
  expect(btn).toBeEnabled()
})

it.each([
  ['offline', 'You are offline. Connect to the internet to delete your account.'],
  ['relogin', 'For your safety, log out and log in again, then delete your account.'],
  ['failed', 'Something went wrong. Try again.'],
])('shows the %s error', async (result, copy) => {
  deleteAccount.mockResolvedValue(result)
  render(<YourData />)
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE')
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(copy)
})

it('marks the sign out as deliberate before deleteUser, and cancels the mark if it fails', async () => {
  order.length = 0
  deleteAccount.mockImplementation(async (deps: { deleteUser: () => Promise<void> }) => { await deps.deleteUser(); return 'done' })
  render(<YourData />)
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE')
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  await vi.waitFor(() => expect(order).toEqual(['mark', 'deleteUser']))
  order.length = 0
  const { deleteUser } = await import('firebase/auth')
  vi.mocked(deleteUser).mockRejectedValueOnce(new Error('boom'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  await vi.waitFor(() => expect(order).toEqual(['mark', 'cancel']))
})
