import type { CalEvent } from '../../src/calendar/eventModel'

/** An event with everything filled in, for tests. */
export const calEvent = (patch: Partial<CalEvent> = {}): CalEvent => ({
  id: 'e1', title: 'Class', notes: '', place: '', calendarId: 'school', color: null, date: '2026-12-16', time: '09:00', minutes: 60, days: 1,
  rrule: null, reminders: [], skips: {}, seriesId: null, seriesDay: null, updatedAt: 0, deletedAt: null, ...patch,
})
