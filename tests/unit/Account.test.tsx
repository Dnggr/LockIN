import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  auth: { currentUser: null as unknown }, local: false, unsynced: false,
  signOutAndClear: vi.fn(), reauth: vi.fn(), update: vi.fn(),
}))
vi.mock('../../src/firebase/app', () => ({ db: {}, auth: m.auth }))
vi.mock('../../src/firebase/mode', () => ({ isLocalMode: () => m.local, LOCAL_UID: 'local' }))
vi.mock('../../src/auth/authService', () => ({ signOutAndClear: m.signOutAndClear, signOutKeepingData: vi.fn() }))
vi.mock('../../src/sync/index', () => {
  const status = { kind: 'synced' }
  return { syncTracker: { hasUnsynced: () => m.unsynced, getStatus: () => status, subscribe: () => () => {}, retry: vi.fn() }, isOnline: () => true, flushAll: vi.fn() }
})
vi.mock('firebase/auth', async (orig) => ({
  ...(await orig<typeof import('firebase/auth')>()),
  reauthenticateWithCredential: m.reauth,
  updatePassword: m.update,
}))
import { Account } from '../../src/account/Account'

const user = (...ids: string[]) => ({ email: 'ana@example.com', providerData: ids.map((providerId) => ({ providerId })) })
beforeEach(() => {
  vi.clearAllMocks()
  m.auth.currentUser = user('password')
  m.local = false
  m.unsynced = false
  m.reauth.mockResolvedValue({})
  m.update.mockResolvedValue(undefined)
})
afterEach(cleanup)

const button = (name: string) => screen.getByRole('button', { name })
async function fill(current: string, next: string, again = next) {
  await userEvent.click(button('Change password'))
  await userEvent.type(screen.getByLabelText('Current password'), current)
  await userEvent.type(screen.getByLabelText('New password'), next)
  await userEvent.type(screen.getByLabelText('New password again'), again)
  await userEvent.click(button('Save password'))
}

describe('Account', () => {
  it('shows who is logged in, and logs out', async () => {
    render(<Account />)
    expect(screen.getByText('ana@example.com')).toBeInTheDocument()
    expect(screen.getByText('Logs in with email and password')).toBeInTheDocument()
    expect(screen.getByText('Synced')).toBeInTheDocument()
    await userEvent.click(button('Log out'))
    expect(m.signOutAndClear).toHaveBeenCalledOnce()
  })
  it('asks first when something is not uploaded', async () => {
    m.unsynced = true
    render(<Account />)
    await userEvent.click(button('Log out'))
    expect(m.signOutAndClear).not.toHaveBeenCalled()
    await userEvent.click(button('Discard and log out'))
    expect(m.signOutAndClear).toHaveBeenCalledOnce()
  })
  it('a Google login has no password to change here', () => {
    m.auth.currentUser = user('google.com')
    render(<Account />)
    expect(screen.getByText('Logs in with Google')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change password' })).toBeNull()
  })
  it('without an account it offers sync, not Log out', () => {
    m.local = true
    render(<Account />)
    expect(button('Set up sync')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull()
  })
})

describe('Change password', () => {
  it('checks the current one, then saves the new one and closes', async () => {
    render(<Account />)
    await fill('old-one', 'new-one')
    expect(m.reauth.mock.calls[0]![1]).toMatchObject({ _email: 'ana@example.com', _password: 'old-one' })
    expect(m.update).toHaveBeenCalledWith(m.auth.currentUser, 'new-one')
    expect(screen.queryByLabelText('New password')).toBeNull()
  })
  it('a wrong current password changes nothing', async () => {
    m.reauth.mockRejectedValue({ code: 'auth/invalid-credential' })
    render(<Account />)
    await fill('nope', 'new-one')
    expect(screen.getByRole('alert')).toHaveTextContent('That is not your current password.')
    expect(m.update).not.toHaveBeenCalled()
    expect(button('Save password')).toBeEnabled()
  })
  it('a short one or a typo is caught before anything is sent', async () => {
    render(<Account />)
    await fill('old-one', 'abc')
    expect(screen.getByRole('alert')).toHaveTextContent('at least 6 characters')
    await userEvent.type(screen.getByLabelText('New password'), 'defg')
    await userEvent.click(button('Save password'))
    expect(screen.getByRole('alert')).toHaveTextContent('not the same')
    expect(m.reauth).not.toHaveBeenCalled()
  })
})
