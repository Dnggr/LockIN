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
  const setDesktopSettings = vi.fn(async (patch: object) => ({ keepInTray: true, openAtLogin: false, quickCapture: true, registered: true, ...patch }))
  window.lockin = {
    getDesktopSettings: vi.fn(async () => ({ keepInTray: true, openAtLogin: false, quickCapture: true, registered: true })),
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
      getDesktopSettings: vi.fn(async () => ({ keepInTray: true, openAtLogin: false, quickCapture: true, registered: true })),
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

it('toggles the quick capture shortcut', async () => {
  const setDesktopSettings = vi.fn(async (patch: object) => ({ keepInTray: true, openAtLogin: false, quickCapture: true, registered: true, ...patch }))
  window.lockin = {
    getDesktopSettings: vi.fn(async () => ({ keepInTray: true, openAtLogin: false, quickCapture: true, registered: true })),
    setDesktopSettings,
  } as unknown as DesktopBridge
  render(<DesktopSettings />)
  const sw = screen.getByRole('switch', { name: 'Quick capture shortcut' })
  await waitFor(() => expect(sw).toBeChecked())
  expect(screen.getByText('Ctrl+Alt+Space')).toBeInTheDocument()
  expect(screen.queryByText('Quick capture shortcut is not available on this desktop.')).toBeNull()
  await userEvent.click(sw)
  expect(setDesktopSettings).toHaveBeenCalledWith({ quickCapture: false })
})

it('says so when the OS refused the shortcut', async () => {
  window.lockin = {
    getDesktopSettings: vi.fn(async () => ({ keepInTray: true, openAtLogin: false, quickCapture: true, registered: false })),
    setDesktopSettings: vi.fn(),
  } as unknown as DesktopBridge
  render(<DesktopSettings />)
  expect(await screen.findByText('Quick capture shortcut is not available on this desktop.')).toBeInTheDocument()
})
