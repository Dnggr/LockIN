import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { AUTOSAVE_DELAY_MS, createAutosaver, flushAppHidden, installExitFlush, type Autosaver } from '../../src/notes/autosaver'
import { flushAll, registerFlush } from '../../src/sync/flushRegistry'

describe('autosaver', () => {
  let save: Mock<(id: string, title: string, content: string) => void>
  let onHistory: Mock<(id: string, content: string) => void>
  let a: Autosaver

  beforeEach(() => {
    vi.useFakeTimers()
    save = vi.fn()
    onHistory = vi.fn()
    a = createAutosaver({ save, onHistory })
  })
  afterEach(() => {
    a.dispose()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('uses a 2000 ms delay', () => {
    expect(AUTOSAVE_DELAY_MS).toBe(2000)
  })

  it('saves 2000 ms after the last change', () => {
    a.change('A', 't', 'one')
    vi.advanceTimersByTime(1500)
    a.change('A', 't', 'two')
    vi.advanceTimersByTime(1500) // t = 3000
    expect(save).not.toHaveBeenCalled()
    vi.advanceTimersByTime(500) // t = 3500
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('A', 't', 'two')
  })

  it("switching notes keeps each page's own content", () => {
    a.change('A', 'a', 'A1')
    vi.advanceTimersByTime(500)
    a.change('B', 'b', 'B1')
    a.flush()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledWith('A', 'a', 'A1')
    expect(save).toHaveBeenCalledWith('B', 'b', 'B1')
    vi.advanceTimersByTime(5000)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('close saves immediately and writes one history copy', () => {
    a.change('A', 't', 'x')
    a.close('A')
    expect(save).toHaveBeenCalledWith('A', 't', 'x')
    expect(onHistory).toHaveBeenCalledTimes(1)
    expect(onHistory).toHaveBeenCalledWith('A', 'x')
    vi.advanceTimersByTime(5000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('close with no edits writes neither', () => {
    a.close('A')
    expect(save).not.toHaveBeenCalled()
    expect(onHistory).not.toHaveBeenCalled()
  })

  it('close after the timer already saved still writes the history copy', () => {
    a.change('A', 't', 'x')
    vi.advanceTimersByTime(2000)
    expect(save).toHaveBeenCalledTimes(1)
    a.close('A')
    expect(save).toHaveBeenCalledTimes(1)
    expect(onHistory).toHaveBeenCalledWith('A', 'x')
    a.close('A')
    expect(onHistory).toHaveBeenCalledTimes(1)
  })

  it('appHidden flushes and copies every edited page once', () => {
    a.change('A', 'a', 'A1')
    a.change('B', 'b', 'B1')
    a.appHidden()
    expect(save).toHaveBeenCalledTimes(2)
    expect(onHistory).toHaveBeenCalledTimes(2)
    a.appHidden()
    expect(onHistory).toHaveBeenCalledTimes(2)
  })

  it('pendingContent returns unsaved content only', () => {
    expect(a.pendingContent('A')).toBeUndefined()
    a.change('A', 't', 'new')
    expect(a.pendingContent('A')).toBe('new')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(a.pendingContent('A')).toBeUndefined()
  })

  it('isDirty is true after change and false after the save', () => {
    expect(a.isDirty('A')).toBe(false)
    a.change('A', 't', 'x')
    expect(a.isDirty('A')).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(a.isDirty('A')).toBe(false)
  })

  it('save throwing keeps the page dirty and a later flush retries it', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    save.mockImplementationOnce(() => { throw new Error('boom') })
    a.change('A', 't', 'x')
    expect(() => a.flush()).not.toThrow()
    expect(err).toHaveBeenCalled()
    expect(a.isDirty('A')).toBe(true)
    a.flush()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith('A', 't', 'x')
    expect(a.isDirty('A')).toBe(false)
  })

  it('onHistory throwing does not break the autosaver', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    onHistory.mockImplementationOnce(() => { throw new Error('boom') })
    a.change('A', 't', 'x')
    expect(() => a.close('A')).not.toThrow()
    expect(err).toHaveBeenCalled()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('checkpoint copies the latest text only when the page was edited since its last copy', () => {
    a.checkpoint('A') // never edited
    expect(onHistory).not.toHaveBeenCalled()
    a.change('A', 't', 'offline text')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS) // saved, no longer dirty, still edited
    a.checkpoint('A')
    expect(onHistory).toHaveBeenCalledTimes(1)
    expect(onHistory).toHaveBeenCalledWith('A', 'offline text')
    a.checkpoint('A') // copied: no longer edited
    a.close('A')
    expect(onHistory).toHaveBeenCalledTimes(1)
  })

  it('never sends a title longer than 1000 characters', () => {
    a.change('A', 'x'.repeat(1500), 'c')
    a.flush()
    expect(save.mock.calls[0][1]).toHaveLength(1000)
  })

  it('flushAppHidden (desktop tray/minimize) flushes like a hidden page, plus every registered flush', () => {
    const other = vi.fn()
    const unregister = registerFlush(other)
    try {
      a.change('A', 't', 'x')
      flushAppHidden(a)
      expect(save).toHaveBeenCalledWith('A', 't', 'x')
      expect(onHistory).toHaveBeenCalledWith('A', 'x')
      expect(other).toHaveBeenCalledTimes(1)
    } finally {
      unregister()
    }
  })

  describe('installExitFlush', () => {
    let cleanup: () => void
    beforeEach(() => { cleanup = installExitFlush(a) })
    afterEach(() => { cleanup() })

    it('pagehide flushes pending text before any timer runs', () => {
      a.change('A', 't', 'x')
      window.dispatchEvent(new Event('pagehide'))
      expect(save).toHaveBeenCalledWith('A', 't', 'x')
    })

    it('visibilitychange hidden writes a history copy for edited pages', () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      try {
        a.change('A', 't', 'x')
        document.dispatchEvent(new Event('visibilitychange'))
        expect(save).toHaveBeenCalledWith('A', 't', 'x')
        expect(onHistory).toHaveBeenCalledWith('A', 'x')
      } finally {
        delete (document as unknown as Record<string, unknown>).visibilityState
      }
    })

    it('visibilitychange while visible does nothing', () => {
      a.change('A', 't', 'x')
      document.dispatchEvent(new Event('visibilitychange'))
      expect(save).not.toHaveBeenCalled()
    })

    it('registers with the flush registry', () => {
      a.change('A', 't', 'x')
      flushAll()
      expect(save).toHaveBeenCalledWith('A', 't', 'x')
    })

    it('cleanup removes all three listeners', () => {
      cleanup()
      a.change('A', 't', 'x')
      window.dispatchEvent(new Event('pagehide'))
      flushAll()
      expect(save).not.toHaveBeenCalled()
    })
  })
})
