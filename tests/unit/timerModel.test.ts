import { describe, expect, it } from 'vitest'
import {
  EXTEND_MS, endsAt, extendTimer, isUp, pauseTimer, recordedMinutes, remainingMs, resumeTimer, startTimer, timerLimitMin,
} from '../../src/focus/timerModel'

const MIN = 60_000
const H = 3600_000

describe('timerModel', () => {
  it('startTimer', () => {
    const s = startTimer('task', 't1', 'Write', 25, 1000)
    expect(s).toMatchObject({ kind: 'task', taskId: 't1', title: 'Write', startedAt: 1000, limitMs: 25 * MIN,
      extended: false, runningSince: 1000, elapsedMs: 0 })
  })
  it('remaining after pause and resume', () => {
    let s = startTimer('task', 't', 'T', 25, 0)
    s = pauseTimer(s, 10 * MIN)
    expect(pauseTimer(s, 20 * MIN)).toEqual(s)
    s = resumeTimer(s, 70 * MIN)
    expect(resumeTimer(s, 75 * MIN)).toEqual(s)
    expect(remainingMs(s, 80 * MIN)).toBe(5 * MIN)
  })
  it('remaining after a long gap', () => {
    const s = startTimer('task', 't', 'T', 25, 0)
    expect(isUp(s, 3 * H)).toBe(true)
    expect(remainingMs(s, 3 * H)).toBe(25 * MIN - 3 * H)
  })
  it('extend once', () => {
    const s = startTimer('task', 't', 'T', 25, 0)
    const e = extendTimer(s)
    const e2 = extendTimer(e)
    expect(remainingMs(e2, 0) - remainingMs(s, 0)).toBe(EXTEND_MS)
    expect(e2).toEqual(e)
  })
  it('endsAt', () => {
    const s = startTimer('task', 't', 'T', 25, 1000)
    expect(endsAt(s)).toBe(1000 + 25 * MIN)
    expect(endsAt(pauseTimer(s, 2000))).toBeNull()
  })
  it('recordedMinutes', () => {
    expect(recordedMinutes(startTimer('task', 't', 'T', 25, 0), 12.4 * MIN)).toBe(12)
    expect(recordedMinutes(startTimer('task', 't', 'T', 25, 0), 3 * H)).toBe(55)
    expect(recordedMinutes(extendTimer(startTimer('task', 't', 'T', 25, 0)), 3 * H)).toBe(65)
  })
  it('timerLimitMin', () => {
    expect(timerLimitMin({ limitMin: 45, estimateMin: 60 })).toBe(45)
    expect(timerLimitMin({ limitMin: null, estimateMin: 60 })).toBe(60)
    expect(timerLimitMin({ limitMin: null, estimateMin: null })).toBe(25)
  })
})
