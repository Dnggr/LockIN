import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CaptureView } from '../../src/capture/CaptureView'
import type { CaptureBridge, CaptureResult } from '../../src/platform'

let shown: () => void
const setup = (result: CaptureResult | Error = { ok: true, where: 'note', label: 'Quick notes' }) => {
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

it('submits on Enter, shows Saved, then hides after 600 ms', async () => {
  const { submit, hide } = setup()
  render(<CaptureView />)
  await userEvent.type(screen.getByLabelText('Capture'), 'Call the dentist{Enter}')
  expect(submit).toHaveBeenCalledWith('Call the dentist')
  expect(await screen.findByText('Saved')).toBeInTheDocument()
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
