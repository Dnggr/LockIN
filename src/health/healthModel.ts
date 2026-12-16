import { addDays, type DateStr } from '../tasks/dates'

export type Mood = 1 | 2 | 3 | 4 | 5

export const MOOD_LABELS: Record<Mood, string> = { 1: 'Awful', 2: 'Bad', 3: 'Okay', 4: 'Good', 5: 'Great' }

export interface ExerciseEntry { id: string; type: string; minutes: number; at: number }

export interface HealthDay {
  date: DateStr
  water: number
  sleepStart: string | null
  sleepEnd: string | null
  exercise: ExerciseEntry[]
  mood: Mood | null
  moodNote: string
  updatedAt: number
}

export function emptyDay(date: DateStr): HealthDay {
  return { date, water: 0, sleepStart: null, sleepEnd: null, exercise: [], mood: null, moodNote: '', updatedAt: 0 }
}

function minutesOfDay(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

/** Hours slept between two clock times; the end is the next morning when it is earlier. Null unless both are valid. */
export function sleepHours(start: string | null, end: string | null): number | null {
  if (start === null || end === null) return null
  const s = minutesOfDay(start)
  const e = minutesOfDay(end)
  if (s === null || e === null) return null
  return ((e - s + 1440) % 1440) / 60
}

export function exerciseMinutes(d: HealthDay): number {
  return d.exercise.reduce((sum, e) => sum + e.minutes, 0)
}

/** `days` dates ending at endDate, oldest first. */
export function dayRange(endDate: DateStr, days: number): DateStr[] {
  return Array.from({ length: days }, (_, i) => addDays(endDate, i - (days - 1)))
}

/** One value per date; null where there is no doc (or pick gives null). */
export function series(
  days: HealthDay[],
  dates: DateStr[],
  pick: (d: HealthDay) => number | null,
): (number | null)[] {
  const byDate = new Map(days.map((d) => [d.date, d]))
  return dates.map((date) => {
    const d = byDate.get(date)
    return d ? pick(d) : null
  })
}
