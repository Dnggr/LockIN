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
import { usePrefsStore } from '../../src/settings/prefsStore'
import { useTemplatesStore } from '../../src/templates/templatesStore'
import { DEFAULT_PREFS } from '../../src/settings/prefsRepo'

afterEach(cleanup)
const select = () => screen.getByLabelText('Journal template') as HTMLSelectElement
const own = (id: string, name: string, deletedAt: number | null = null) => ({ id, name, content: '', createdAt: 1, deletedAt })

it('lists Blank, the built-in and the own templates, and saves the choice', async () => {
  const setPrefs = vi.fn()
  usePrefsStore.setState({ prefs: DEFAULT_PREFS, setPrefs })
  useTemplatesStore.setState({ loaded: true, templates: [own('t1', 'Mine'), own('t2', 'Gone', 5)] })
  render(<MemoryRouter><SettingsView /></MemoryRouter>)
  const texts = [...select().options].map((o) => o.text)
  expect(texts[0]).toBe('Blank')
  expect(texts).toContain('Meeting notes')
  expect(texts).toContain('Mine')
  expect(texts).not.toContain('Gone')
  await userEvent.selectOptions(select(), 't1')
  expect(setPrefs).toHaveBeenCalledWith({ journalTemplate: 't1' })
})

it('shows Blank when the chosen own template was deleted', () => {
  usePrefsStore.setState({ prefs: { ...DEFAULT_PREFS, journalTemplate: 't2' } })
  useTemplatesStore.setState({ loaded: true, templates: [own('t2', 'Gone', 5)] })
  render(<MemoryRouter><SettingsView /></MemoryRouter>)
  expect(select().selectedOptions[0].text).toBe('Blank')
})
