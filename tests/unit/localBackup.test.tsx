import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/mode', () => ({ isLocalMode: () => true, LOCAL_UID: 'local', MODE_KEY: 'lockin.mode' }))
const zip = new Uint8Array([1])
vi.mock('../../src/account/exportData', () => ({ buildExport: vi.fn(async () => zip) }))

import { backUpOnce } from '../../src/local/autoBackup'
import { backupDue, BackupNotice } from '../../src/local/BackupNotice'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'

const DAY = 86_400_000
const note = (id: string, deletedAt: number | null = null) => ({ id, title: id, deletedAt })
const bridge = { getBackupInfo: vi.fn(), saveBackup: vi.fn() }

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  window.lockin = bridge as never
  bridge.getBackupInfo.mockResolvedValue({ dir: 'd', last: null, count: 0 })
  useTasksStore.setState({ tasks: [] })
  usePagesStore.setState({ pages: [note('a')], loaded: true, ctx: () => ({}) } as never)
})
afterEach(() => { cleanup(); delete window.lockin })

it('saves one copy a day', async () => {
  expect(await backUpOnce()).toBe(true)
  expect(bridge.saveBackup).toHaveBeenCalledWith(zip)
  bridge.getBackupInfo.mockResolvedValue({ dir: 'd', last: Date.now(), count: 1 })
  expect(await backUpOnce()).toBe(false)
  bridge.getBackupInfo.mockResolvedValue({ dir: 'd', last: Date.now() - DAY, count: 1 })
  expect(await backUpOnce()).toBe(true)
  expect(bridge.saveBackup).toHaveBeenCalledTimes(2)
})

it('saves nothing when all is in Trash or not loaded, so good copies stay', async () => {
  usePagesStore.setState({ pages: [note('a', 5)] } as never)
  expect(await backUpOnce()).toBe(false)
  usePagesStore.setState({ pages: [note('a')], loaded: false } as never)
  expect(await backUpOnce()).toBe(false)
  expect(bridge.saveBackup).not.toHaveBeenCalled()
})

it('reminds a week after there is something to lose, then monthly', () => {
  const now = Date.now()
  expect(backupDue(2, now)).toBe(false)
  expect(backupDue(3, now)).toBe(false)
  expect(backupDue(3, now + 6 * DAY)).toBe(false)
  expect(backupDue(3, now + 7 * DAY)).toBe(true)
  localStorage.setItem('lockin.lastExport', String(now + 7 * DAY))
  expect(backupDue(3, now + 36 * DAY)).toBe(false)
  expect(backupDue(3, now + 37 * DAY)).toBe(true)
})

it('Not now hides the reminder for a month', async () => {
  localStorage.setItem('lockin.nextBackupNudge', '1')
  usePagesStore.setState({ pages: [note('a'), note('b'), note('c')] } as never)
  render(<MemoryRouter><BackupNotice /></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(screen.queryByLabelText('Backup')).toBeNull()
  expect(backupDue(3, Date.now() + 29 * DAY)).toBe(false)
  expect(backupDue(3, Date.now() + 31 * DAY)).toBe(true)
})
