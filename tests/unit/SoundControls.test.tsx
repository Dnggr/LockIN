import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('../../src/focus/focusRepo', () => ({ recordSession: vi.fn() }))

import { MemoryRouter } from 'react-router'
import { FocusBar } from '../../src/focus/FocusBar'
import { FocusView } from '../../src/focus/FocusView'
import { SOUND_KEY, useSoundStore } from '../../src/focus/sounds'
import { useTimerStore } from '../../src/focus/timerStore'

afterEach(() => {
  cleanup()
  act(() => {
    useTimerStore.setState({ timer: null })
    useSoundStore.setState({ muted: false, needsResume: false })
  })
})

describe('focus sound controls', () => {
  it('the Focus page shows Sound, Volume and Chime before a timer starts, and saves changes', () => {
    render(<MemoryRouter><FocusView /></MemoryRouter>)
    fireEvent.change(screen.getByRole('combobox', { name: 'Sound' }), { target: { value: 'rain' } })
    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '70' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chime' }))
    expect(JSON.parse(localStorage.getItem(SOUND_KEY)!)).toEqual({ sound: 'rain', volume: 70, chime: false })
    act(() => useSoundStore.getState().setChime(true))
  })

  it('the focus bar has a mute toggle', () => {
    act(() => useTimerStore.getState().startPomodoro())
    render(<MemoryRouter><FocusBar /></MemoryRouter>)
    const mute = screen.getByRole('button', { name: 'Mute sound' })
    expect(mute).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(mute)
    const unmute = screen.getByRole('button', { name: 'Unmute sound' })
    expect(unmute).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem(SOUND_KEY) ?? '').not.toContain('muted')
    fireEvent.click(unmute)
    expect(screen.getByRole('button', { name: 'Mute sound' })).toBeInTheDocument()
  })

  it('the speaker becomes Resume sound when the audio is suspended, and keeps its size (I5)', () => {
    act(() => useTimerStore.getState().startPomodoro())
    render(<MemoryRouter><FocusBar /></MemoryRouter>)
    const before = screen.getByRole('button', { name: 'Mute sound' }).className
    act(() => useSoundStore.setState({ needsResume: true }))
    const resume = screen.getByRole('button', { name: 'Resume sound' })
    expect(resume).toHaveTextContent('')
    expect(resume.className).toBe(before)
    expect(screen.queryByRole('button', { name: 'Mute sound' })).toBeNull()
  })
})
