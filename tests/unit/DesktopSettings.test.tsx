import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DesktopSettings } from '../../src/layout/DesktopSettings'
import type { DesktopBridge } from '../../src/platform'

afterEach(() => {
  cleanup()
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

it('logs a failed read or save and keeps the previous state', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const setDesktopSettings = vi.fn(async () => { throw new Error('ipc down') })
    window.lockin = {
      getDesktopSettings: vi.fn(async () => ({ keepInTray: true, openAtLogin: false })),
      setDesktopSettings,
    } as unknown as DesktopBridge
    render(<DesktopSettings />)
    const tray = screen.getByLabelText('Keep LockIN running in the tray when the window is closed')
    await waitFor(() => expect(tray).toBeChecked())
    await userEvent.click(tray)
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(tray).toBeChecked()
  } finally {
    error.mockRestore()
  }
})

it('logs a failed read', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    window.lockin = {
      getDesktopSettings: vi.fn(async () => { throw new Error('ipc down') }),
      setDesktopSettings: vi.fn(),
    } as unknown as DesktopBridge
    render(<DesktopSettings />)
    await waitFor(() => expect(error).toHaveBeenCalled())
  } finally {
    error.mockRestore()
  }
})
