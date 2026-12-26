import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { About } from '../../src/layout/About'
import { APP_VERSION, isNewer } from '../../src/layout/updates'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const answer = (version: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ version }) })))
const check = async () => {
  render(<About />)
  await userEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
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
it('offers a newer version', async () => {
  answer('99.0.0')
  await check()
  expect(await screen.findByText(/LockIN 99\.0\.0 is out/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Download it' })).toHaveAttribute('href', 'https://github.com/Dnggr/LockIN#download')
})
it('says when there is none, and when it could not check', async () => {
  answer(APP_VERSION)
  await check()
  expect(await screen.findByText('You have the newest version.')).toBeInTheDocument()
  cleanup()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  answer('<html>')
  await check()
  expect(await screen.findByText(/Could not check/)).toBeInTheDocument()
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
