import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DesktopSettings } from '../../src/layout/DesktopSettings'
import type { DesktopBridge } from '../../src/platform'

afterEach(() => {
  delete window.lockin
})

it('shows both settings and saves a change', async () => {
  const setDesktopSettings = vi.fn(async (patch: object) => ({ keepInTray: true, openAtLogin: false, ...patch }))
  window.lockin = {
    getDesktopSettings: vi.fn(async () => ({ keepInTray: true, openAtLogin: false })),
    setDesktopSettings,
  } as unknown as DesktopBridge
  render(<DesktopSettings />)
  const tray = screen.getByLabelText('Keep LockIN running in the tray when the window is closed')
  const login = screen.getByLabelText('Start LockIN when I log in')
  await waitFor(() => expect(tray).toBeChecked())
  expect(login).not.toBeChecked()
  await userEvent.click(login)
  expect(setDesktopSettings).toHaveBeenCalledWith({ openAtLogin: true })
  await waitFor(() => expect(login).toBeChecked())
})
