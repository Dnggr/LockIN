import { describe, expect, it } from 'vitest'
import { mergeCalendars, calendarOf } from '../../src/calendar/calendars'
import { clicked, drawn, moved, resized, taskPatch, type Spot } from '../../src/calendar/drag'
import { calendarItems, itemLabel, partOn } from '../../src/calendar/items'
import { columns, lanes } from '../../src/calendar/layout'
import type { Task } from '../../src/tasks/taskModel'
import { calEvent } from './calEvent'

const CALS = mergeCalendars([])
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: '2026-12-16', estimateMin: 25, limitMin: 19, actualMin: null, status: 'open',
  reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const items = (events: Parameters<typeof calendarItems>[0], tasks: Task[] = [], cals = CALS) => calendarItems(events, cals, tasks, '2026-12-14', '2026-12-20')
const spot = (zone: Spot['zone'], day: string, min = 0): Spot => ({ zone, day, min })

describe('calendars', () => {
  it('a changed built-in one stays one; removed ones go, and their events show in the first', () => {
    const cals = mergeCalendars([{ id: 'school', name: 'College' }, { id: 'work', removed: true }, { id: 'x', name: 'Gym', color: 'grape', order: 5 }])
    expect(cals.map((c) => c.name)).toEqual(['Tasks', 'Personal', 'College', 'Gym'])
    expect(calendarOf(cals, 'work').id).toBe('personal')
  })
})

describe('calendarItems', () => {
  it('lists long ones, all-day events, by time, then plain tasks and deadlines', () => {
    const list = items(
      [calEvent({ id: 'a', title: 'Late', time: '20:00' }), calEvent({ id: 'b', title: 'Holiday', time: null }), calEvent({ id: 'c', title: 'Trip', time: null, date: '2026-12-15', days: 3 }), calEvent({ id: 'd', title: 'Early', time: '07:00' })],
      [task('Plain'), task('Planned', { startTime: '10:00' }), task('Alarm', { reminderAt: new Date(2026, 11, 16, 8).getTime() }), task('Due', { targetDate: '2026-12-10', deadline: '2026-12-16' })],
    )
    expect(list.map((i) => i.title)).toEqual(['Trip', 'Holiday', 'Early', 'Alarm', 'Planned', 'Late', 'Plain', 'Due'])
    expect(list.map(itemLabel).slice(2, 5)).toEqual(['Early, 7:00 AM to 8:00 AM', 'Alarm, 8:00 AM', 'Planned, 10:00 AM to 10:25 AM'])
  })
  it('hides hidden calendars, tasks too', () => {
    const cals = mergeCalendars([{ id: 'school', hidden: true }, { id: 'tasks', hidden: true }])
    expect(items([calEvent(), calEvent({ id: 'w', title: 'Shift', calendarId: 'work' })], [task('T')], cals).map((i) => i.title)).toEqual(['Shift'])
  })
  it('cuts an event over midnight in two', () => {
    const [i] = items([calEvent({ time: '22:00', minutes: 240 })])
    expect(partOn(i, '2026-12-16')).toEqual({ from: 1320, to: 1440 })
    expect(partOn(i, '2026-12-17')).toEqual({ from: 0, to: 120 })
    expect(partOn(i, '2026-12-18')).toBeNull()
  })
})

describe('layout', () => {
  it('puts what overlaps side by side and lets the rest have the full width', () => {
    const parts = [{ from: 540, to: 660 }, { from: 600, to: 660 }, { from: 660, to: 720 }]
    expect(columns(parts)).toEqual([{ left: 0, width: 0.5 }, { left: 0.5, width: 0.5 }, { left: 0, width: 1 }])
  })
  it('takes the free room to the right', () => {
    const [long, , , free] = columns([{ from: 0, to: 300 }, { from: 0, to: 60 }, { from: 0, to: 60 }, { from: 120, to: 180 }])
    expect(long.width).toBeCloseTo(1 / 3)
    expect(free).toEqual({ left: 1 / 3, width: 2 / 3 })
  })
  it('one past midnight is one line, on the day it starts', () => {
    const out = lanes(items([calEvent({ title: 'Party', time: '22:00', minutes: 240 })]), ['2026-12-16', '2026-12-17'])
    expect(out.map((d) => d.length)).toEqual([1, 0])
    expect(out[0][0]).toMatchObject({ first: true, last: true })
  })
  it('a bar keeps its line on every day, and is round only at its ends', () => {
    const list = items([calEvent({ id: 'c', title: 'Trip', time: null, date: '2026-12-15', days: 2 }), calEvent({ id: 'b', title: 'One', time: null, date: '2026-12-15' }), calEvent({ id: 'd', title: 'Two', time: null, date: '2026-12-16' })])
    const out = lanes(list, ['2026-12-15', '2026-12-16'])
    expect(out.map((d) => d.map((s) => s && s.item.title))).toEqual([['Trip', 'One'], ['Trip', 'Two']])
    expect([out[0][0]!.first, out[0][0]!.last, out[1][0]!.first, out[1][0]!.last]).toEqual([true, false, false, true])
  })
})

describe('drag', () => {
  const [at9] = items([calEvent()])
  const [allDay] = items([calEvent({ time: null, days: 2 })])
  it('moves in steps from where it was grabbed, over midnight too', () => {
    expect(moved(at9, spot('time', '2026-12-16', 570), spot('time', '2026-12-17', 640))).toMatchObject({ date: '2026-12-17', min: 615, minutes: 60 })
    expect(moved(at9, spot('time', '2026-12-16', 599), spot('time', '2026-12-16', 0))).toMatchObject({ date: '2026-12-15', min: 1380 })
  })
  it('between the hours and the row above', () => {
    expect(moved(at9, spot('time', '2026-12-16', 570), spot('lane', '2026-12-18'))).toMatchObject({ date: '2026-12-18', min: null, days: 1 })
    expect(moved(allDay, spot('lane', '2026-12-17'), spot('time', '2026-12-18', 605))).toMatchObject({ date: '2026-12-18', min: 600, minutes: 60 })
  })
  it('in the month only the day changes, by as many days as the pointer moved', () => {
    expect(moved(at9, spot('month', '2026-12-16'), spot('month', '2026-12-24'))).toMatchObject({ date: '2026-12-24', min: 540 })
    expect(moved(allDay, spot('month', '2026-12-17'), spot('month', '2026-12-18'))).toMatchObject({ date: '2026-12-17', days: 2 })
  })
  it('the edge: never shorter than a step, and may pass midnight', () => {
    expect(resized(at9, spot('time', '2026-12-16', 631)).minutes).toBe(90)
    expect(resized(at9, spot('time', '2026-12-16', 300)).minutes).toBe(15)
    expect(resized(at9, spot('time', '2026-12-17', 60)).minutes).toBe(960)
  })
  it('draws up as well as down, and days across', () => {
    expect(drawn(spot('time', '2026-12-16', 610), spot('time', '2026-12-16', 545))).toMatchObject({ min: 540, minutes: 75 })
    expect(drawn(spot('month', '2026-12-18'), spot('month', '2026-12-16'))).toMatchObject({ date: '2026-12-16', min: null, days: 3 })
    expect(clicked(spot('time', '2026-12-16', 1435))).toMatchObject({ min: 1380, minutes: 60 })
  })
  it('a task: gets a start and an estimate, keeps a limit set by hand', () => {
    const w = { date: '2026-12-16', min: 600, minutes: 30, days: 1 }
    expect(taskPatch(task('t', { targetDate: null, estimateMin: null, limitMin: null }), w, 75)).toEqual({ targetDate: '2026-12-16', startTime: '10:00', estimateMin: 30, limitMin: 23 })
    expect(taskPatch(task('t', { startTime: '09:00', limitMin: 10 }), { ...w, minutes: 60 }, 75)).toEqual({ startTime: '10:00', estimateMin: 60 })
    expect(taskPatch(task('t', { startTime: '09:00' }), { ...w, min: null, date: '2026-12-18' }, 75)).toEqual({ targetDate: '2026-12-18', startTime: null })
  })
})
