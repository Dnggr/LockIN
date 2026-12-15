import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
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
