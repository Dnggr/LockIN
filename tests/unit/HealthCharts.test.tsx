import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HealthCharts } from '../../src/health/HealthCharts'
import { emptyDay, type HealthDay } from '../../src/health/healthModel'
import { useHealthStore } from '../../src/health/healthStore'
import { usePrefsStore } from '../../src/settings/prefsStore'

const day = (date: string, patch: Partial<HealthDay> = {}): HealthDay => ({ ...emptyDay(date), ...patch })
const load = (days: HealthDay[]) =>
  useHealthStore.setState({ days, byDate: Object.fromEntries(days.map((d) => [d.date, d])), loaded: true })
const marks = (name: string, tag: string) => screen.getByRole('img', { name }).querySelectorAll(tag)

afterEach(cleanup)

describe('HealthCharts', () => {
  it('draws one water bar per day with data, and a goal line', () => {
    usePrefsStore.setState({ prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
    load([day('2026-12-14', { water: 5 }), day('2026-12-15', { water: 8 }), day('2026-12-16', { water: 3 })])
    render(<HealthCharts endDate="2026-12-16" />)
    expect(marks('Water, last 7 days', 'rect.mark')).toHaveLength(3)
    expect(screen.getByRole('img', { name: 'Water, last 7 days' }).querySelector('line[stroke-dasharray]')).not.toBeNull()
  })

  it('draws no mark for a day without a doc, and covers 30 days on toggle', async () => {
    load([day('2026-11-20', { water: 2 }), day('2026-12-16', { water: 1 })])
    render(<HealthCharts endDate="2026-12-16" />)
    expect(marks('Water, last 7 days', 'rect.mark')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: '30 days' }))
    expect(marks('Water, last 30 days', 'rect.mark')).toHaveLength(2)
  })

  it('draws mood as dots and sleep and exercise as bars', () => {
    load([
      day('2026-12-16', { mood: 4, sleepStart: '23:30', sleepEnd: '07:00', exercise: [{ id: 'a', type: 'Run', minutes: 30, at: 1 }] }),
      day('2026-12-15', { mood: 2 }),
    ])
    render(<HealthCharts endDate="2026-12-16" />)
    expect(marks('Mood, last 7 days', 'circle.mark')).toHaveLength(2)
    expect(marks('Sleep, last 7 days', 'rect.mark')).toHaveLength(1)
    expect(marks('Exercise, last 7 days', 'rect.mark')).toHaveLength(1)
  })

  it('leaves out charts with nothing in them, and the whole section when the month is empty', async () => {
    load([day('2026-11-01', { water: 2 }), day('2026-12-01', { mood: 3 })])
    render(<HealthCharts endDate="2026-12-16" />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('Nothing logged in the last 7 days.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '30 days' }))
    expect(screen.getAllByRole('img')).toHaveLength(1)
    cleanup()
    load([day('2026-11-01', { water: 2 })])
    expect(render(<HealthCharts endDate="2026-12-16" />).container).toBeEmptyDOMElement()
  })
})
