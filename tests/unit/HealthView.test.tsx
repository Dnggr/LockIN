import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))
vi.mock('../../src/health/healthRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/health/healthRepo')>()),
  addWater: vi.fn(),
  setSleep: vi.fn(),
  addExercise: vi.fn(() => 'e1'),
  removeExercise: vi.fn(),
  setMood: vi.fn(),
}))
vi.mock('../../src/settings/prefsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/settings/prefsRepo')>()),
  setPrefsDoc: vi.fn(),
}))

import { HealthView } from '../../src/health/HealthView'
import { emptyDay, type HealthDay } from '../../src/health/healthModel'
import { useHealthStore } from '../../src/health/healthStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { addExercise, addWater, removeExercise, setMood, setSleep } from '../../src/health/healthRepo'
import { setPrefsDoc } from '../../src/settings/prefsRepo'

const day = (date: string, patch: Partial<HealthDay> = {}): HealthDay => ({ ...emptyDay(date), ...patch })
const load = (days: HealthDay[]) =>
  useHealthStore.setState({ uid: 'u1', days, byDate: Object.fromEntries(days.map((d) => [d.date, d])), loaded: true })
const plus = () => screen.getByRole('button', { name: 'Add a glass' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0))
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
  load([])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('HealthView', () => {
  it('shows the title and the disclaimer', () => {
    render(<HealthView />)
    expect(screen.getByRole('heading', { name: 'Health' })).toBeTruthy()
    expect(screen.getByText('LockIN only records what you enter. It does not give medical advice.')).toBeTruthy()
  })

  it('adds water to today, and keeps minus rendered but disabled at zero', async () => {
    render(<HealthView />)
    expect(screen.getByRole('button', { name: 'Remove a glass' })).toBeDisabled()
    await userEvent.click(plus())
    await userEvent.click(plus())
    expect(addWater).toHaveBeenCalledTimes(2)
    expect(addWater).toHaveBeenLastCalledWith(expect.anything(), '2026-12-16', 1)
  })

  it('shows count / goal and minus when water is above zero', async () => {
    load([day('2026-12-16', { water: 3 })])
    render(<HealthView />)
    expect(screen.getByText('3 / 8')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove a glass' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Remove a glass' }))
    expect(addWater).toHaveBeenCalledWith(expect.anything(), '2026-12-16', -1)
  })

  it('edits the water goal on blur and snaps back when invalid', async () => {
    render(<HealthView />)
    const input = screen.getByLabelText('Goal') as HTMLInputElement
    // Backspacing to empty must not snap back while typing.
    await userEvent.clear(input)
    expect(input.value).toBe('')
    expect(setPrefsDoc).not.toHaveBeenCalled()
    await userEvent.type(input, '10')
    expect(setPrefsDoc).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(setPrefsDoc).toHaveBeenCalledTimes(1)
    expect(setPrefsDoc).toHaveBeenCalledWith(expect.anything(), { waterGoal: 10 })
    await userEvent.clear(input)
    await userEvent.type(input, '31')
    fireEvent.blur(input)
    expect(setPrefsDoc).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('8')
  })

  it('commits the water goal on Enter', async () => {
    render(<HealthView />)
    const input = screen.getByLabelText('Goal') as HTMLInputElement
    await userEvent.clear(input)
    await userEvent.type(input, '12{Enter}')
    expect(setPrefsDoc).toHaveBeenCalledWith(expect.anything(), { waterGoal: 12 })
  })

  it('limits the exercise type to 50 characters', () => {
    render(<HealthView />)
    expect((screen.getByLabelText('Type') as HTMLInputElement).maxLength).toBe(50)
  })

  it('logs yesterday when yesterday is picked and leaves today alone', async () => {
    render(<HealthView />)
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-15' } })
    await userEvent.click(plus())
    expect(addWater).toHaveBeenCalledTimes(1)
    expect(addWater).toHaveBeenCalledWith(expect.anything(), '2026-12-15', 1)
    await userEvent.click(screen.getByRole('button', { name: 'Good' }))
    expect(setMood).toHaveBeenCalledWith(expect.anything(), '2026-12-15', 4)
  })

  it('moves to the new day after midnight when today is selected', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 23, 59, 30))
    render(<HealthView />)
    await act(async () => { vi.setSystemTime(new Date(2026, 11, 17, 0, 0, 10)); vi.advanceTimersByTime(60_000) })
    await userEvent.click(plus())
    expect(addWater).toHaveBeenCalledWith(expect.anything(), '2026-12-17', 1)
  })

  it('computes sleep hours and saves the times', () => {
    render(<HealthView />)
    fireEvent.change(screen.getByLabelText('Bedtime'), { target: { value: '23:30' } })
    fireEvent.change(screen.getByLabelText('Wake time'), { target: { value: '07:00' } })
    expect(screen.getByText('7.5 h')).toBeTruthy()
    expect(setSleep).toHaveBeenLastCalledWith(expect.anything(), '2026-12-16', '23:30', '07:00')
  })

  it('sets and clears the mood', async () => {
    render(<HealthView />)
    await userEvent.click(screen.getByRole('button', { name: 'Good' }))
    expect(setMood).toHaveBeenLastCalledWith(expect.anything(), '2026-12-16', 4)
    load([day('2026-12-16', { mood: 4 })])
    await userEvent.click(screen.getByRole('button', { name: 'Good' }))
    expect(setMood).toHaveBeenLastCalledWith(expect.anything(), '2026-12-16', null)
  })

  it('saves the mood note on blur', () => {
    load([day('2026-12-16', { mood: 3 })])
    render(<HealthView />)
    const note = screen.getByLabelText('Note')
    fireEvent.change(note, { target: { value: 'tired' } })
    fireEvent.blur(note)
    expect(setMood).toHaveBeenCalledWith(expect.anything(), '2026-12-16', 3, 'tired')
  })

  it('adds and removes exercise, validating input', async () => {
    load([day('2026-12-16', { exercise: [{ id: 'x1', type: 'Walk', minutes: 20, at: 1 }] })])
    render(<HealthView />)
    expect(screen.getByText('Walk, 20 min')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Remove Walk' }))
    expect(removeExercise).toHaveBeenCalledWith(expect.anything(), '2026-12-16', 'x1')

    const add = screen.getByRole('button', { name: 'Add exercise' })
    await userEvent.type(screen.getByLabelText('Minutes'), '30')
    await userEvent.click(add)
    expect(addExercise).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Type'), 'Run')
    await userEvent.clear(screen.getByLabelText('Minutes'))
    await userEvent.type(screen.getByLabelText('Minutes'), '601')
    await userEvent.click(add)
    expect(addExercise).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByLabelText('Minutes'))
    await userEvent.type(screen.getByLabelText('Minutes'), '30')
    await userEvent.click(add)
    expect(addExercise).toHaveBeenCalledWith(expect.anything(), '2026-12-16', 'Run', 30)
  })

  it('invalid minutes disable Add exercise and say why (M11)', async () => {
    load([])
    render(<HealthView />)
    await userEvent.type(screen.getByLabelText('Type'), 'Run')
    const add = screen.getByRole('button', { name: 'Add exercise' })
    expect(screen.queryByText('Enter whole minutes, 1 to 600.')).toBeNull()
    for (const v of ['-5', '0', '601', '2.5']) {
      await userEvent.clear(screen.getByLabelText('Minutes'))
      await userEvent.type(screen.getByLabelText('Minutes'), v)
      expect(add).toBeDisabled()
      expect(screen.getByText('Enter whole minutes, 1 to 600.')).toBeTruthy()
    }
    await userEvent.clear(screen.getByLabelText('Minutes'))
    await userEvent.type(screen.getByLabelText('Minutes'), '30')
    expect(add).toBeEnabled()
    expect(screen.queryByText('Enter whole minutes, 1 to 600.')).toBeNull()
  })
})
