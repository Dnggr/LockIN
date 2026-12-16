import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CaptureView } from '../../src/capture/CaptureView'
import type { CaptureBridge, CaptureResult } from '../../src/platform'

let shown: () => void
const setup = (result: CaptureResult | Error = { ok: true, where: 'note', label: 'Added to Quick notes' }) => {
  const submit = vi.fn(async () => { if (result instanceof Error) throw result; return result })
  const hide = vi.fn()
  window.capture = { submit, hide, onShow: (cb: () => void) => { shown = cb } } as CaptureBridge
  return { submit, hide }
}

beforeEach(() => vi.useRealTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete window.capture
})

it('shows the placeholder verbatim and focuses the input', () => {
  setup()
  render(<CaptureView />)
  const box = screen.getByLabelText('Capture')
  expect(box).toHaveAttribute('placeholder', 'Capture a note — start with "t " for a task')
  expect(box).toHaveFocus()
})

it('submits on Enter, says where it went, then hides after about 900 ms', async () => {
  const { submit, hide } = setup()
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'Call the dentist{Enter}')
  expect(submit).toHaveBeenCalledWith('Call the dentist')
  expect(await screen.findByText('Added to Quick notes')).toBeInTheDocument()
  await new Promise((r) => setTimeout(r, 600))
  expect(hide).not.toHaveBeenCalled()
  await waitFor(() => expect(hide).toHaveBeenCalledTimes(1), { timeout: 1500 })
  expect(screen.getByLabelText('Capture')).toHaveValue('')
})

it('passes the t prefix through untouched', async () => {
  const { submit } = setup({ ok: true, where: 'task', label: 'x' })
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 't Buy milk tomorrow{Enter}')
  expect(submit).toHaveBeenCalledWith('t Buy milk tomorrow')
})

it('shows an error inline and does not hide', async () => {
  const { hide } = setup({ ok: false, message: 'Log in to LockIN first.' })
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'Idea{Enter}')
  expect(await screen.findByText('Log in to LockIN first.')).toBeInTheDocument()
  await new Promise((r) => setTimeout(r, 800))
  expect(hide).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Capture')).toHaveValue('Idea')
})

it('shows an error when the bridge throws', async () => {
  setup(new Error('ipc down'))
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'Idea{Enter}')
  expect(await screen.findByText('Could not save. Try again.')).toBeInTheDocument()
})

it('ignores empty input', async () => {
  const { submit } = setup()
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), '   {Enter}')
  expect(submit).not.toHaveBeenCalled()
})

it('Esc hides', async () => {
  const { hide } = setup()
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'x{Escape}')
  expect(hide).toHaveBeenCalledTimes(1)
})

it('clears the text and error each time it is shown', async () => {
  setup({ ok: false, message: 'nope' })
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'Idea{Enter}')
  await screen.findByText('nope')
  act(() => shown())
  expect(screen.getByLabelText('Capture')).toHaveValue('')
  expect(screen.queryByText('nope')).toBeNull()
  expect(screen.getByLabelText('Capture')).toHaveFocus()
})

it('ignores a result that arrives after the window was shown again', async () => {
  let release: (r: CaptureResult) => void = () => {}
  const submit = vi.fn(() => new Promise<CaptureResult>((r) => { release = r }))
  const hide = vi.fn()
  window.capture = { submit, hide, onShow: (cb: () => void) => { shown = cb } } as CaptureBridge
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'old{Enter}')
  act(() => shown())
  await act(async () => { release({ ok: true, where: 'note', label: 'Added to Quick notes' }) })
  expect(screen.queryByText('Added to Quick notes')).toBeNull()
  await new Promise((r) => setTimeout(r, 1100))
  expect(hide).not.toHaveBeenCalled()
})

it('repaints the stored theme each time it is shown', () => {
  setup()
  render(<CaptureView />)
  localStorage.setItem('lockin.theme', 'light')
  act(() => shown())
  expect(document.documentElement.classList.contains('dark')).toBe(false)
  localStorage.setItem('lockin.theme', 'dark')
  act(() => shown())
  expect(document.documentElement.classList.contains('dark')).toBe(true)
  localStorage.removeItem('lockin.theme')
})
