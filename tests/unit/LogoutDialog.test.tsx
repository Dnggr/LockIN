import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(cleanup)
import { LogoutDialog } from '../../src/auth/LogoutDialog'

it('shows warning and wires buttons', async () => {
  const onCancel = vi.fn()
  const onDiscard = vi.fn()
  render(<LogoutDialog onCancel={onCancel} onDiscard={onDiscard} />)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(screen.getByText('Not uploaded yet. Stay logged in or discard.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Stay logged in' }))
  expect(onCancel).toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Discard and log out' }))
  expect(onDiscard).toHaveBeenCalled()
})

it('Escape cancels (stays logged in) and never discards', () => {
  const onCancel = vi.fn()
  const onDiscard = vi.fn()
  render(<LogoutDialog onCancel={onCancel} onDiscard={onDiscard} />)
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(onCancel).toHaveBeenCalledTimes(1)
  expect(onDiscard).not.toHaveBeenCalled()
})

it('other keys do not cancel', () => {
  const onCancel = vi.fn()
  render(<LogoutDialog onCancel={onCancel} onDiscard={vi.fn()} />)
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' })
  expect(onCancel).not.toHaveBeenCalled()
})
