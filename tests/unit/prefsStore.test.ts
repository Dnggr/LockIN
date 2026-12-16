import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {}, auth: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn() } }))
let emit: (p: unknown) => void = () => {}
vi.mock('../../src/settings/prefsRepo', async (orig) => ({
  ...(await orig<typeof import('../../src/settings/prefsRepo')>()),
  listenPrefs: vi.fn((_ctx: unknown, cb: (p: unknown) => void) => { emit = cb; return () => {} }),
}))
import { usePrefsStore } from '../../src/settings/prefsStore'

beforeEach(() => usePrefsStore.getState().start('u'))

describe('prefsStore loaded', () => {
  it('is false until the first snapshot, also when no doc exists', () => {
    expect(usePrefsStore.getState().loaded).toBe(false)
    emit(null)
    expect(usePrefsStore.getState().loaded).toBe(true)
  })
  it('is false again after a restart', () => {
    emit({ parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'x' })
    expect(usePrefsStore.getState().prefs.journalTemplate).toBe('x')
    usePrefsStore.getState().start('v')
    expect(usePrefsStore.getState().loaded).toBe(false)
  })
})
