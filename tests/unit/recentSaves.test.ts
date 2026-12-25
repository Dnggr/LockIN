import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Page } from '../../src/notes/pageModel'
import { onRecentSaves, RECENT_SAVE_MS, rememberSave, withRecentSaves } from '../../src/notes/recentSaves'

const page = (title: string, content: string, updatedAt: number, id = 'a') => ({ id, title, content, updatedAt, pinned: false }) as Page
const text = (pages: Page[]) => withRecentSaves(pages).map((p) => `${p.title}|${p.content}`)
const changed = vi.fn()
let stop: () => void
beforeEach(() => { vi.useFakeTimers(); changed.mockReset(); stop = onRecentSaves(changed) })
afterEach(() => { stop(); vi.useRealTimers() })

it('an older copy arriving after a save does not undo it', () => {
  rememberSave('a', { title: 'Draft', content: 'one' }, 100)
  expect(changed).toHaveBeenCalledOnce()
  expect(text([page('', '', 50)])).toEqual(['Draft|one'])
  expect(text([page('', '', 50)])).toEqual(['Draft|one'])
  expect(text([page('Draft', 'one', 100)])).toEqual(['Draft|one'])
})

it('once the list has shown the save, any later change counts, even one with an older clock', () => {
  rememberSave('a', { title: 'Draft', content: 'one' }, 100)
  withRecentSaves([page('Draft', 'one', 100)])
  expect(text([page('Other device', 'two', 20)])).toEqual(['Other device|two'])
})

it('a second save keeps the fields of the first that are not shown yet', () => {
  rememberSave('a', { title: 'Draft', content: 'one' }, 100)
  rememberSave('a', { content: 'two' }, 200)
  expect(text([page('', '', 50)])).toEqual(['Draft|two'])
  expect(text([page('Draft', 'one', 100)])).toEqual(['Draft|two'])
  expect(text([page('Draft', 'two', 200)])).toEqual(['Draft|two'])
})

it('an old copy that happens to say the same does not end the wait', () => {
  rememberSave('a', { content: 'one' }, 300)
  expect(text([page('T', 'one', 100)])).toEqual(['T|one'])
  expect(text([page('T', 'two', 200)])).toEqual(['T|one'])
})

it('gives way to the list after a while, and tells it', () => {
  rememberSave('a', { content: 'one' }, 100)
  changed.mockReset()
  vi.advanceTimersByTime(RECENT_SAVE_MS)
  expect(changed).toHaveBeenCalledOnce()
  expect(text([page('T', 'two', 50)])).toEqual(['T|two'])
})

it('leaves other notes alone, and never brings back one that is gone', () => {
  rememberSave('a', { content: 'one' }, 100)
  expect(text([page('B', 'b', 1, 'b')])).toEqual(['B|b'])
})
