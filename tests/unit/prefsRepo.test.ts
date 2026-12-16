import { describe, expect, it } from 'vitest'
import { coerce, DEFAULT_PREFS } from '../../src/settings/prefsRepo'

describe('prefs coerce waterGoal', () => {
  it('defaults to 8', () => expect(DEFAULT_PREFS.waterGoal).toBe(8))
  it.each([0, 31, 'x', 2.5, null, undefined])('%s becomes 8', (v) => expect(coerce({ waterGoal: v }).waterGoal).toBe(8))
  it.each([1, 12, 30])('%s is kept', (v) => expect(coerce({ waterGoal: v }).waterGoal).toBe(v))
})

describe('prefs coerce journalTemplate', () => {
  it('defaults to blank', () => expect(DEFAULT_PREFS.journalTemplate).toBe('blank'))
  it.each([1, '', null, undefined, {}])('%s becomes blank', (v) => expect(coerce({ journalTemplate: v }).journalTemplate).toBe('blank'))
  it.each(['blank', 'builtin:Meeting notes', 'abc123'])('%s is kept', (v) => expect(coerce({ journalTemplate: v }).journalTemplate).toBe(v))
})
