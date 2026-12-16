import { describe, expect, it } from 'vitest'
import {
  averageOf, focusPerDay, sleepSeries, habitGrid, localDay, niceScale, ojtCumulative, rangeDates, sum, tasksDonePerDay, OJT_DEFAULT_TARGET,
} from '../../src/stats/statsModel'
import { activeOjtLog } from '../../src/templates/ojtModel'
import { emptyDay } from '../../src/health/healthModel'
import type { FocusSession } from '../../src/focus/focusStore'
import type { Task } from '../../src/tasks/taskModel'
import type { Habit } from '../../src/motivation/motivationModel'
import type { HoursEntry, HoursLog } from '../../src/templates/ojtModel'

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const session = (startedAt: number, minutes: number): FocusSession => ({ id: String(startedAt), taskId: null, startedAt, endedAt: startedAt + minutes * 60000, minutes })
const task = (completedAt: number | null, patch: Partial<Task> = {}): Task => ({
  id: String(completedAt), title: 't', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'done', reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

describe('rangeDates', () => {
  it('covers 7, 30 and 90 days ending at the end date, oldest first', () => {
    for (const n of [7, 30, 90] as const) {
      const r = rangeDates('2026-12-16', n)
      expect(r).toHaveLength(n)
      expect(r.at(-1)).toBe('2026-12-16')
    }
    expect(rangeDates('2026-12-16', 7)[0]).toBe('2026-12-10')
    expect(rangeDates('2026-12-16', 30)[0]).toBe('2026-11-17')
    expect(rangeDates('2026-12-16', 90)[0]).toBe('2026-09-18')
  })
})

describe('localDay', () => {
  it('uses the local calendar day, not UTC', () => {
    expect(localDay(at(2026, 12, 16, 0, 5))).toBe('2026-12-16')
    expect(localDay(at(2026, 12, 16, 23, 55))).toBe('2026-12-16')
  })
})

describe('focusPerDay', () => {
  const dates = rangeDates('2026-12-16', 7)
  it('is all zeros for no sessions', () => {
    expect(focusPerDay([], dates)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
  it('sums minutes per local day', () => {
    const out = focusPerDay([session(at(2026, 12, 16, 9), 25), session(at(2026, 12, 16, 15), 50), session(at(2026, 12, 12, 8), 30)], dates)
    expect(out).toEqual([0, 0, 30, 0, 0, 0, 75])
  })
  it('attributes a session spanning midnight wholly to its start day', () => {
    const out = focusPerDay([session(at(2026, 12, 15, 23, 40), 60)], dates)
    expect(out[5]).toBe(60)
    expect(out[6]).toBe(0)
  })
  it('ignores sessions outside the range', () => {
    expect(sum(focusPerDay([session(at(2026, 12, 1), 25), session(at(2026, 12, 17), 25)], dates))).toBe(0)
  })
})

describe('tasksDonePerDay', () => {
  const dates = rangeDates('2026-12-16', 7)
  it('counts done tasks by completion day and skips open, deleted and undated ones', () => {
    const out = tasksDonePerDay(
      [
        task(at(2026, 12, 16, 8)), task(at(2026, 12, 16, 22)), task(at(2026, 12, 14)),
        task(at(2026, 12, 16), { status: 'open' }), task(at(2026, 12, 16), { deletedAt: 5 }), task(null),
      ],
      dates,
    )
    expect(out).toEqual([0, 0, 0, 0, 1, 0, 2])
  })
})

describe('ojtCumulative', () => {
  const log = (id: string, targetHours: number, deletedAt: number | null = null): HoursLog => ({ id, name: 'OJT', targetHours, createdAt: 0, deletedAt })
  const entry = (logId: string, date: string, timeIn: string, timeOut: string, patch: Partial<HoursEntry> = {}): HoursEntry => ({
    id: `${logId}${date}${timeIn}`, logId, date, timeIn, timeOut, breakMin: 0, work: '', createdAt: 0, deletedAt: null, ...patch,
  })
  const dates = rangeDates('2026-12-16', 7)
  it('is empty without logs or entries', () => {
    const r = ojtCumulative([], [], dates)
    expect(r.total).toBe(0)
    expect(r.hasData).toBe(false)
    expect(r.target).toBe(OJT_DEFAULT_TARGET)
  })
  it('accumulates all-time hours, including before the range', () => {
    const r = ojtCumulative(
      [log('a', 486)],
      [entry('a', '2026-12-01', '08:00', '16:00'), entry('a', '2026-12-11', '08:00', '12:00'), entry('a', '2026-12-16', '08:00', '12:00'), entry('a', '2026-12-20', '08:00', '12:00')],
      dates,
    )
    expect(r.values).toEqual([8, 12, 12, 12, 12, 12, 16])
    expect(r.total).toBe(16) // the 12-20 entry is dated after the range end (today), so the tile skips it
    expect(r.target).toBe(486)
    expect(r.hasData).toBe(true)
  })
  it('uses only the oldest live log, as Today and the OJT page do', () => {
    const logs = [{ ...log('b', 50), createdAt: 20 }, { ...log('a', 100), createdAt: 10 }, { ...log('c', 999, 1), createdAt: 1 }]
    const r = ojtCumulative(
      logs,
      [entry('a', '2026-12-16', '08:00', '12:00'), entry('b', '2026-12-16', '08:00', '16:00'), entry('c', '2026-12-16', '08:00', '12:00'), entry('a', '2026-12-15', '08:00', '12:00', { deletedAt: 3 })],
      dates,
    )
    expect(activeOjtLog(logs)?.id).toBe('a')
    expect(r.target).toBe(100)
    expect(r.total).toBe(4)
  })
})

describe('habitGrid', () => {
  const habit = (patch: Partial<Habit>): Habit => ({ id: 'h', name: 'Read', days: [1, 2, 3, 4, 5], checkins: {}, createdAt: at(2026, 1, 1), deletedAt: null, ...patch })
  it('has 84 cells ending today, with off-schedule, missed, done and future states', () => {
    // 2026-12-16 is a Wednesday
    const g = habitGrid([habit({ checkins: { '2026-12-16': true, '2026-12-15': true } })], '2026-12-16')
    expect(g).toHaveLength(1)
    const cells = g[0].cells
    expect(cells).toHaveLength(84)
    expect(cells[83]).toEqual({ date: '2026-12-16', state: 'done' })
    expect(cells[82].state).toBe('done')
    expect(cells[81].state).toBe('missed') // Mon 14th
    expect(cells[80].state).toBe('off') // Sun 13th
  })
  it('treats days before the habit existed as off, and skips deleted habits', () => {
    const g = habitGrid([habit({ createdAt: at(2026, 12, 14) }), habit({ id: 'x', deletedAt: 1 })], '2026-12-16')
    expect(g).toHaveLength(1)
    expect(g[0].cells[80].state).toBe('off')
    expect(g[0].cells[0].state).toBe('off')
  })
  it('keeps a check-in on an off-schedule day as done', () => {
    const g = habitGrid([habit({ checkins: { '2026-12-13': true } })], '2026-12-16')
    expect(g[0].cells[80].state).toBe('done')
  })
  it('is empty for no habits', () => {
    expect(habitGrid([], '2026-12-16')).toEqual([])
  })
})

describe('averageOf and niceScale', () => {
  it('averages ignoring nulls, null when none', () => {
    expect(averageOf([null, 6, 8, null])).toBe(7)
    expect(averageOf([null])).toBeNull()
    expect(averageOf([])).toBeNull()
  })
  it('picks clean ticks that reach the max', () => {
    expect(niceScale(0)).toEqual({ max: 4, ticks: [0, 1, 2, 3, 4] })
    expect(niceScale(130)).toEqual({ max: 150, ticks: [0, 50, 100, 150] })
    expect(niceScale(9)).toEqual({ max: 10, ticks: [0, 5, 10] })
    expect(niceScale(486).max).toBeGreaterThanOrEqual(486)
  })
})

describe('sleepSeries', () => {
  it('treats 0 h and over 16 h as no data, so they never reach the chart or the average', () => {
    const day = (date: string, start: string, end: string) => ({ ...emptyDay(date), sleepStart: start, sleepEnd: end })
    const dates = ['2026-12-14', '2026-12-15', '2026-12-16']
    const v = sleepSeries([day('2026-12-14', '23:00', '07:00'), day('2026-12-15', '07:00', '07:00'), day('2026-12-16', '06:00', '23:30')], dates)
    expect(v).toEqual([8, null, null])
    expect(averageOf(v)).toBe(8)
  })
})
