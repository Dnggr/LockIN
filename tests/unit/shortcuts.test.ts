import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createShortcutHandler, isTypingTarget, SHORTCUTS } from '../../src/ui/shortcuts'

const acts = () => ({ go: vi.fn(), newNote: vi.fn(), newTask: vi.fn(), showHelp: vi.fn() })
const ev = (key: string, init: Partial<KeyboardEvent> = {}, target: EventTarget = document.body) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  Object.defineProperty(e, 'target', { value: target })
  return e
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

describe('isTypingTarget', () => {
  it('is true for inputs, textareas, selects and contenteditable (and their children)', () => {
    document.body.innerHTML = '<input id="i"><textarea id="t"></textarea><select id="s"></select><div contenteditable="true"><p id="c">x</p></div><button id="b">b</button>'
    for (const id of ['i', 't', 's', 'c']) expect(isTypingTarget(document.getElementById(id))).toBe(true)
    expect(isTypingTarget(document.getElementById('b'))).toBe(false)
    expect(isTypingTarget(document.body)).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('non-text controls', () => {
  it('a focused checkbox, radio, button or range does not block shortcuts; text-like inputs do', () => {
    document.body.innerHTML = ['checkbox', 'radio', 'button', 'range', 'submit'].map((t) => `<input type="${t}" id="${t}">`).join('') +
      '<button id="b">b</button>' + ['text', 'search', 'date', 'time', 'number'].map((t) => `<input type="${t}" id="${t}">`).join('')
    for (const id of ['checkbox', 'radio', 'button', 'range', 'submit', 'b']) expect(isTypingTarget(document.getElementById(id))).toBe(false)
    for (const id of ['text', 'search', 'date', 'time', 'number']) expect(isTypingTarget(document.getElementById(id))).toBe(true)
    const a = acts(); const h = createShortcutHandler(a)
    h.handle(ev('n', {}, document.getElementById('checkbox')!))
    expect(a.newNote).toHaveBeenCalledTimes(1)
  })
})

describe('createShortcutHandler', () => {
  it('n makes a note and ? opens the sheet (Shift allowed for ?)', () => {
    const a = acts(); const h = createShortcutHandler(a)
    h.handle(ev('n'))
    h.handle(ev('?', { shiftKey: true }))
    expect(a.newNote).toHaveBeenCalledTimes(1)
    expect(a.showHelp).toHaveBeenCalledTimes(1)
  })

  it('ignores typing targets, modifiers, IME, repeats and open dialogs', () => {
    const a = acts(); const h = createShortcutHandler(a)
    document.body.innerHTML = '<input id="i"><div contenteditable="true" id="c"></div>'
    h.handle(ev('n', {}, document.getElementById('i')!))
    h.handle(ev('?', { shiftKey: true }, document.getElementById('c')!))
    h.handle(ev('n', { ctrlKey: true }))
    h.handle(ev('n', { altKey: true }))
    h.handle(ev('n', { metaKey: true }))
    h.handle(ev('n', { shiftKey: true }))
    h.handle(ev('?', { ctrlKey: true, shiftKey: true }))
    h.handle(ev('n', { isComposing: true }))
    h.handle(ev('n', { keyCode: 229 }))
    h.handle(ev('n', { repeat: true }))
    document.body.innerHTML = '<div role="dialog"></div>'
    h.handle(ev('n'))
    h.handle(ev('?', { shiftKey: true }))
    document.body.innerHTML = '<div role="alertdialog"></div>'
    h.handle(ev('n'))
    document.body.innerHTML = '<div role="menu"></div>'
    h.handle(ev('n'))
    expect(a.newNote).not.toHaveBeenCalled()
    expect(a.showHelp).not.toHaveBeenCalled()
  })

  it('g then a letter goes to the page', () => {
    const a = acts(); const h = createShortcutHandler(a)
    const pairs: Record<string, string> = { t: '/today', n: '/notes', k: '/tasks', c: '/calendar', f: '/focus', h: '/health', s: '/settings' }
    for (const [k, path] of Object.entries(pairs)) {
      h.handle(ev('g')); h.handle(ev(k))
      expect(a.go).toHaveBeenLastCalledWith(path)
    }
    expect(a.newNote).not.toHaveBeenCalled()
  })

  it('the g sequence times out after 1 s', () => {
    const a = acts(); const h = createShortcutHandler(a)
    h.handle(ev('g')); vi.advanceTimersByTime(999); h.handle(ev('t'))
    expect(a.go).toHaveBeenCalledTimes(1)
    h.handle(ev('g')); vi.advanceTimersByTime(1000); h.handle(ev('t'))
    expect(a.go).toHaveBeenCalledTimes(1)
  })

  it('a different key after g cancels the sequence', () => {
    const a = acts(); const h = createShortcutHandler(a)
    h.handle(ev('g')); h.handle(ev('x')); h.handle(ev('t'))
    expect(a.go).not.toHaveBeenCalled()
    h.handle(ev('g')); h.handle(ev('g')); h.handle(ev('t')) // second g restarts nothing: cancelled
    expect(a.go).not.toHaveBeenCalled()
  })

  it('typing into an input between g and the letter cancels it', () => {
    const a = acts(); const h = createShortcutHandler(a)
    document.body.innerHTML = '<input id="i">'
    h.handle(ev('g')); h.handle(ev('a', {}, document.getElementById('i')!)); h.handle(ev('t'))
    expect(a.go).not.toHaveBeenCalled()
  })

  it('a bare Shift press does not cancel the sequence', () => {
    const a = acts(); const h = createShortcutHandler(a)
    h.handle(ev('g')); h.handle(ev('Shift', { shiftKey: true })); h.handle(ev('t'))
    expect(a.go).toHaveBeenCalledWith('/today')
  })
})

describe('g a', () => {
  it('goes to Stats, and the palette action shows the same keys', async () => {
    const a = acts(); const h = createShortcutHandler(a)
    h.handle(ev('g')); h.handle(ev('a'))
    expect(a.go).toHaveBeenCalledWith('/stats')
    const { shortcutFor } = await import('../../src/ui/shortcuts')
    expect(shortcutFor('Go to Stats')).toEqual(['g', 'a'])
  })
})

describe('SHORTCUTS', () => {
  it('lists every key the handler uses', () => {
    const labels = SHORTCUTS.map((s) => s.keys.join(' '))
    expect(labels).toContain('Ctrl K')
    expect(labels).toContain('?')
    expect(labels).toContain('n')
    for (const k of ['t', 'n', 'k', 'c', 'f', 'h', 'a', 's']) expect(labels).toContain(`g ${k}`)
  })
})

describe('suspended', () => {
  it('ignores single keys while a new note is waiting for focus', () => {
    const a = { ...acts(), suspended: () => true }; const h = createShortcutHandler(a)
    h.handle(ev('n'))
    h.handle(ev('g')); h.handle(ev('t'))
    expect(a.newNote).not.toHaveBeenCalled()
    expect(a.go).not.toHaveBeenCalled()
  })
})

it('t asks for a new task, and g then t still goes to Today', () => {
  const a = acts(); const h = createShortcutHandler(a)
  h.handle(ev('t'))
  expect(a.newTask).toHaveBeenCalledTimes(1)
  h.handle(ev('g')); h.handle(ev('t'))
  expect(a.go).toHaveBeenCalledWith('/today')
  expect(a.newTask).toHaveBeenCalledTimes(1)
})
