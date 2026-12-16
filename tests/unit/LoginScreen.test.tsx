import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({
  signInEmail: vi.fn(async () => {}),
  signUpEmail: vi.fn(async () => {}),
  resetPassword: vi.fn(async () => {}),
  signInGoogle: vi.fn(async () => {}),
}))
const plat = vi.hoisted(() => ({ getPlatform: vi.fn(() => 'electron') }))
vi.mock('../../src/auth/authService', async () => ({
  ...svc,
  friendlyAuthError: (c: string) => `err:${c}`,
}))
vi.mock('../../src/platform', () => plat)
vi.mock('../../src/auth/authHealth', async () => ({
  takeSignedOutNotice: () => {
    const had = sessionStorage.getItem('lockin.signedOutNotice') === '1'
    sessionStorage.removeItem('lockin.signedOutNotice')
    return had
  },
}))

import { LoginScreen } from '../../src/auth/LoginScreen'

describe('LoginScreen', () => {
  beforeEach(() => { cleanup(); vi.clearAllMocks(); plat.getPlatform.mockReturnValue('electron') })

  it('logs in with typed values', async () => {
    render(<LoginScreen />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'secret1')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(svc.signInEmail).toHaveBeenCalledWith('a@b.co', 'secret1')
  })

  it('disables buttons while an action is pending', async () => {
    let resolve!: () => void
    svc.signInEmail.mockReturnValueOnce(new Promise<void>((r) => { resolve = r }))
    render(<LoginScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(screen.getByRole('button', { name: 'Log in' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled()
    resolve()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled())
  })

  it('shows friendly error on failure', async () => {
    svc.signInEmail.mockRejectedValueOnce({ code: 'auth/wrong-password' })
    render(<LoginScreen />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByText('err:auth/wrong-password')).toBeInTheDocument()
  })

  it('sends reset email', async () => {
    render(<LoginScreen />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(svc.resetPassword).toHaveBeenCalledWith('a@b.co')
    expect(await screen.findByText('Password reset email sent.')).toBeInTheDocument()
  })

  it('hides Google on web, shows on electron', () => {
    const { unmount } = render(<LoginScreen />)
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
    unmount()
    plat.getPlatform.mockReturnValue('web')
    render(<LoginScreen />)
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  })
})

describe('LoginScreen signed-out notice', () => {
  it('shows the notice once after a revoked login', () => {
    cleanup()
    sessionStorage.setItem('lockin.signedOutNotice', '1')
    render(<LoginScreen />)
    expect(screen.getByRole('status')).toHaveTextContent('You were signed out. Log in again to keep syncing.')
    expect(sessionStorage.getItem('lockin.signedOutNotice')).toBeNull()
  })
})
