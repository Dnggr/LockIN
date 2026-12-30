import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {}, auth: {} }))
const status = vi.hoisted(() => ({ kind: 'synced' }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), hasUnsynced: () => false, getStatus: () => status, subscribe: () => () => {}, retry: vi.fn() },
  isOnline: () => true,
}))
import { SettingsView } from '../../src/layout/SettingsView'

afterEach(() => {
  cleanup()
  localStorage.clear()
  delete document.documentElement.dataset.motion
})

it('the Animations select updates data-motion and storage', async () => {
  render(<MemoryRouter><SettingsView /></MemoryRouter>)
  const select = screen.getByLabelText('Animations')
  expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(['On', 'Reduced', 'Off'])
  await userEvent.selectOptions(select, 'off')
  expect(document.documentElement.dataset.motion).toBe('off')
  expect(localStorage.getItem('lockin.motion')).toBe('off')
  await userEvent.selectOptions(select, 'reduced')
  expect(document.documentElement.dataset.motion).toBe('reduced')
})
