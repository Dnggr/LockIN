import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { About } from '../../src/layout/About'
import { UpdateCard } from '../../src/layout/UpdateCard'
import { APP_VERSION, isNewer } from '../../src/layout/updates'
import { startUpdate, useUpdateStore } from '../../src/layout/updateStore'
import type { UpdateResult } from '../../src/platform'
import { registerFlush } from '../../src/sync/flushRegistry'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); useUpdateStore.setState({ state: { kind: 'idle' } }) })
const answer = (version: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ version }) })))
const press = async () => {
  render(<><About /><UpdateCard /></>)
  await userEvent.click(screen.getByRole('button', { name: 'Update LockIN' }))
}

it('compares versions as numbers', () => {
  expect(isNewer('1.10.0', '1.9.9')).toBe(true)
  expect(isNewer('2.0.0', '1.9.9')).toBe(true)
  expect(isNewer('1.2.0', '1.2.0')).toBe(false)
  expect(isNewer('1.1.9', '1.2.0')).toBe(false)
})
it('asks nobody until pressed, and shows the version', () => {
  answer('9.0.0')
  render(<About />)
  expect(screen.getByText(`LockIN ${APP_VERSION}`)).toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})
it('in a browser, offers the download of a newer version', async () => {
  answer('99.0.0')
  await press()
  expect(await screen.findByText(/LockIN 99\.0\.0 is out/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', 'https://github.com/Dnggr/LockIN#download')
})
it('says when there is none, and when it could not check', async () => {
  answer(APP_VERSION)
  await press()
  expect(await screen.findByText('You have the newest version.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByText('You have the newest version.')).toBeNull()
  cleanup()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  answer('<html>')
  await press()
  expect(await screen.findByText(/Could not check/)).toBeInTheDocument()
})

describe('in the desktop app', () => {
  let finish: (r: UpdateResult) => void
  let percent: (n: number) => void
  const installUpdate = vi.fn(() => new Promise<UpdateResult>((r) => { finish = r }))
  beforeEach(() => {
    installUpdate.mockClear()
    window.lockin = { installUpdate, onUpdateProgress: (cb: (n: number) => void) => { percent = cb } } as unknown as typeof window.lockin
  })
  afterEach(() => { delete window.lockin })

  it('one press saves, downloads with progress and installs; a second press starts nothing', async () => {
    const saved = vi.fn()
    const off = registerFlush(saved)
    answer('99.0.0')
    await press()
    expect(await screen.findByText('Downloading LockIN 99.0.0')).toBeInTheDocument()
    expect(saved).toHaveBeenCalled()
    act(() => percent(42))
    expect(screen.getByText('42%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Update LockIN' })).toBeDisabled()
    await startUpdate()
    expect(installUpdate).toHaveBeenCalledTimes(1)
    expect(installUpdate).toHaveBeenCalledWith('99.0.0')
    await act(async () => finish({ kind: 'started' }))
    expect(screen.getByText('LockIN closes and opens again by itself.')).toBeInTheDocument()
    off()
  })
  it('a failure says so, keeps the button, and can be tried again', async () => {
    answer('99.0.0')
    await press()
    await screen.findByText('Downloading LockIN 99.0.0')
    await act(async () => finish({ kind: 'failed', message: 'The download did not work.' }))
    expect(screen.getByText(/The download did not work\. LockIN .* still works\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(installUpdate).toHaveBeenCalledTimes(2)
    await act(async () => finish({ kind: 'cancelled' }))
    expect(screen.getByText('The update was cancelled.')).toBeInTheDocument()
  })
})

it('shows the licenses, and hides them again', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => 'LockIN\n\nMIT License' })))
  render(<About />)
  await userEvent.click(screen.getByRole('button', { name: 'Show licenses' }))
  expect(await screen.findByLabelText('Licenses')).toHaveTextContent('MIT License')
  await userEvent.click(screen.getByRole('button', { name: 'Hide licenses' }))
  expect(screen.queryByLabelText('Licenses')).toBeNull()
})
it('does not show some other page as the licenses', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<!doctype html>' })))
  render(<About />)
  await userEvent.click(screen.getByRole('button', { name: 'Show licenses' }))
  expect(await screen.findByLabelText('Licenses')).toHaveTextContent('could not be loaded')
})
