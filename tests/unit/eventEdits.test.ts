import { describe, expect, it } from 'vitest'
import { planDelete, planEdit, undoWrites, type Write } from '../../src/calendar/eventEdits'
import { occurrences, type CalEvent } from '../../src/calendar/eventModel'
import { calEvent } from './calEvent'

/** What the database would hold after the writes. */
function apply(events: CalEvent[], writes: Write[]): CalEvent[] {
  const map = new Map(events.map((e) => [e.id, structuredClone(e)]))
  for (const { id, set, skip } of writes) {
    const e = { ...(map.get(id) ?? ({ id, updatedAt: 0, skips: {} } as unknown as CalEvent)), ...set }
    e.skips = { ...e.skips }
    for (const [d, on] of Object.entries(skip ?? {})) if (on) e.skips[d] = true; else delete e.skips[d]
    map.set(id, e)
  }
  return [...map.values()]
}
const shown = (events: CalEvent[], from = '2026-12-01', to = '2027-01-10') =>
  events.flatMap((e) => occurrences(e, from, to)).map((o) => `${o.date} ${o.event.time ?? 'all day'} ${o.event.title}`).sort()

// Tuesdays and Thursdays from 2026-12-15, until 2026-12-31: 15, 17, 22, 24, 29, 31.
const series = calEvent({ id: 's', date: '2026-12-15', rrule: 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231' })
const newId = () => 'new'
const edit = (events: CalEvent[], date: string, next: Parameters<typeof planEdit>[3], scope: 'one' | 'later' | 'all') => {
  const writes = planEdit(events, events[0], date, next, scope, newId)
  return { writes, after: apply(events, writes) }
}

describe('planEdit', () => {
  it('a single event changes only what was given', () => {
    expect(planEdit([], calEvent(), '2026-12-16', { date: '2026-12-18', time: '10:00' }, 'one', newId)).toEqual([{ id: 'e1', set: { date: '2026-12-18', time: '10:00' } }])
  })
  it('one: that day becomes an event of its own, the rest stays', () => {
    const { after } = edit([series], '2026-12-22', { date: '2026-12-23', time: '11:00' }, 'one')
    expect(shown(after)).toEqual(['2026-12-15 09:00 Class', '2026-12-17 09:00 Class', '2026-12-23 11:00 Class', '2026-12-24 09:00 Class', '2026-12-29 09:00 Class', '2026-12-31 09:00 Class'])
  })
  it('all: moving by a day takes the weekdays, the skips and the end along', () => {
    const { after } = edit([{ ...series, skips: { '2026-12-17': true } }], '2026-12-22', { date: '2026-12-23', time: '10:00' }, 'all')
    expect(shown(after)).toEqual(['2026-12-16', '2026-12-23', '2026-12-25', '2026-12-30', '2027-01-01'].map((d) => `${d} 10:00 Class`))
  })
  it('all: a day that was changed on its own keeps its change', () => {
    const one = edit([series], '2026-12-22', { title: 'Exam' }, 'one').after
    expect(shown(edit(one, '2026-12-15', { time: '08:00' }, 'all').after)).toContain('2026-12-22 09:00 Exam')
    expect(shown(edit(one, '2026-12-15', { time: '08:00' }, 'all').after)).toHaveLength(6)
  })
  it('later: ends the series the day before and starts a new one; own ones go with it', () => {
    const one = edit([series], '2026-12-29', { title: 'Exam' }, 'one').after
    const { after } = edit(one, '2026-12-22', { time: '13:00' }, 'later')
    expect(shown(after)).toEqual(['2026-12-15 09:00 Class', '2026-12-17 09:00 Class', '2026-12-22 13:00 Class', '2026-12-24 13:00 Class', '2026-12-29 09:00 Exam', '2026-12-31 13:00 Class'])
    expect(after.find((e) => e.title === 'Exam')!.seriesId).toBe('new')
  })
  it('later: a series of 6 times stays 6 times', () => {
    const six = { ...series, rrule: 'FREQ=WEEKLY;BYDAY=TU,TH;COUNT=6' }
    expect(shown(edit([six], '2026-12-22', { time: '13:00' }, 'later').after)).toHaveLength(6)
  })
  it('later on the first day is all of it', () => {
    const { writes } = edit([series], '2026-12-15', { time: '13:00' }, 'later')
    expect(writes).toHaveLength(1)
    expect(writes[0].id).toBe('s')
  })
  it('a new rule starts on its first day; no rule any more leaves the one looked at', () => {
    expect(shown(edit([series], '2026-12-15', { rrule: 'FREQ=WEEKLY;BYDAY=FR;COUNT=2' }, 'all').after)).toEqual(['2026-12-18 09:00 Class', '2026-12-25 09:00 Class'])
    expect(shown(edit([series], '2026-12-22', { rrule: null }, 'all').after)).toEqual(['2026-12-22 09:00 Class'])
  })
})

describe('planEdit, series that are easy to get wrong', () => {
  const days = (events: CalEvent[], from = '2027-01-01', to = '2027-04-30') => shown(events, from, to).map((s) => s.slice(0, 10))
  it('"every week" picked on a Friday of a daily series is on Fridays', () => {
    const daily = calEvent({ id: 's', date: '2027-01-04', rrule: 'FREQ=DAILY' })
    expect(days(edit([daily], '2027-01-08', { rrule: 'FREQ=WEEKLY' }, 'all').after, '2027-01-01', '2027-01-22')).toEqual(['2027-01-08', '2027-01-15', '2027-01-22'])
    expect(days(edit([daily], '2027-01-20', { rrule: 'FREQ=MONTHLY' }, 'all').after)).toEqual(['2027-01-20', '2027-02-20', '2027-03-20', '2027-04-20'])
  })
  it('monthly: every one lands on the day it was dropped on', () => {
    const monthly = calEvent({ id: 's', date: '2027-01-20', rrule: 'FREQ=MONTHLY', skips: { '2027-03-20': true } })
    expect(days(edit([monthly], '2027-02-20', { date: '2027-03-02' }, 'all').after)).toEqual(['2027-02-02', '2027-03-02'])
    const last = calEvent({ id: 's', date: '2027-01-26', rrule: 'FREQ=MONTHLY;BYDAY=-1TU' })
    expect(days(edit([last], '2027-01-26', { date: '2027-01-27' }, 'all').after)).toEqual(['2027-01-27', '2027-02-24', '2027-03-31', '2027-04-28'])
    const second = calEvent({ id: 's', date: '2027-01-30', rrule: 'FREQ=MONTHLY;INTERVAL=2' })
    expect(days(edit([second], '2027-03-30', { date: '2027-03-31' }, 'all').after, '2027-01-01', '2027-08-31')).toEqual(['2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31'])
  })
  it('every 2 weeks on two days: both move by as much, over the end of the week too', () => {
    const two = calEvent({ id: 's', date: '2027-01-04', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR' })
    expect(days(edit([two], '2027-01-04', { date: '2027-01-07' }, 'all').after, '2027-01-01', '2027-01-31')).toEqual(['2027-01-07', '2027-01-11', '2027-01-21', '2027-01-25'])
  })
  it('after a move, changing another day does not write over the one changed before', () => {
    const daily = calEvent({ id: 's', date: '2027-01-02', rrule: 'FREQ=DAILY;COUNT=5' })
    const one = edit([daily], '2027-01-04', { title: 'Exam' }, 'one').after
    const moved = edit(one, '2027-01-02', { date: '2027-01-03' }, 'all').after
    const { after } = edit(moved, '2027-01-04', { title: 'Quiz' }, 'one')
    expect(after.filter((e) => e.deletedAt === null).map((e) => e.title).sort()).toEqual(['Class', 'Exam', 'Quiz'])
  })
  it('a day changed again after an Undo shows in Trash when deleted', () => {
    const first = edit([series], '2026-12-22', { title: 'Exam' }, 'one')
    const undone = apply(first.after, undoWrites(first.writes, [series], 9))
    const again = edit(undone, '2026-12-22', { title: 'Exam' }, 'one').after
    const exam = again.find((e) => e.title === 'Exam')!
    expect(apply(again, planDelete(again, exam, exam.date, 'one', 5)).find((e) => e.id === exam.id)).toMatchObject({ deletedAt: 5, undoTrashed: false })
  })
})

describe('planDelete', () => {
  const del = (events: CalEvent[], date: string, scope: 'one' | 'later' | 'all') => apply(events, planDelete(events, events[0], date, scope, 5))
  it('one, later and all', () => {
    expect(shown(del([series], '2026-12-22', 'one'))).toHaveLength(5)
    expect(shown(del([series], '2026-12-22', 'later'))).toEqual(['2026-12-15 09:00 Class', '2026-12-17 09:00 Class'])
    const one = edit([series], '2026-12-29', { title: 'Exam' }, 'one').after
    expect(shown(del(one, '2026-12-22', 'all'))).toEqual([])
    expect(shown(del(one, '2026-12-22', 'later'))).toHaveLength(2)
  })
})

it('undo brings back what was shown before, for every change', () => {
  const one = edit([series], '2026-12-29', { title: 'Exam' }, 'one').after
  const before = shown(one)
  for (const scope of ['one', 'later', 'all'] as const) {
    for (const writes of [planEdit(one, one[0], '2026-12-22', { date: '2026-12-23' }, scope, newId), planDelete(one, one[0], '2026-12-22', scope, 5)]) {
      const after = apply(one, writes)
      expect(shown(after)).not.toEqual(before)
      expect(shown(apply(after, undoWrites(writes, one, 9)))).toEqual(before)
    }
  }
})
