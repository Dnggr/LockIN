import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@capacitor/app'
import { getPlatform } from '../../src/platform'
import { installAndroidBack } from '../../src/layout/androidBack'
import { ShortcutsSheet } from '../../src/ui/ShortcutsSheet'

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(), minimizeApp: vi.fn(), exitApp: vi.fn() },
}))
vi.mock('../../src/platform', () => ({ getPlatform: vi.fn() }))

type BackEvent = { canGoBack: boolean }
const listener = (): (e: BackEvent) => void => {
  const calls = vi.mocked(App.addListener).mock.calls
  return calls[calls.length - 1][1] as unknown as (e: BackEvent) => void
}

// A dialog that closes on Escape the way SearchDialog does (React onKeyDown on the role=dialog element).
function FakeDialog({ onClose }: { onClose(): void }) {
  return (
    <div role="dialog" aria-modal="true" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <input aria-label="query" />
    </div>
  )
}

let back: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.mocked(App.addListener).mockReset()
  vi.mocked(App.minimizeApp).mockReset()
  vi.mocked(App.exitApp).mockReset()
  vi.mocked(getPlatform).mockReset().mockReturnValue('android')
  back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  back.mockRestore()
  document.body.innerHTML = ''
})

describe('installAndroidBack', () => {
  it('does nothing on web or electron', () => {
    for (const p of ['web', 'electron'] as const) {
      vi.mocked(getPlatform).mockReturnValue(p)
      installAndroidBack()
    }
    expect(App.addListener).not.toHaveBeenCalled()
  })

  it('registers a backButton listener on android', () => {
    installAndroidBack()
    expect(App.addListener).toHaveBeenCalledWith('backButton', expect.any(Function))
  })

  it('closes an open ShortcutsSheet instead of navigating back', () => {
    const onClose = vi.fn()
    render(<ShortcutsSheet open onClose={onClose} />)
    installAndroidBack()
    listener()({ canGoBack: true })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(back).not.toHaveBeenCalled()
    expect(App.minimizeApp).not.toHaveBeenCalled()
  })

  it('closes an open React dialog (SearchDialog-like) instead of navigating back', () => {
    const onClose = vi.fn()
    render(<FakeDialog onClose={onClose} />)
    installAndroidBack()
    listener()({ canGoBack: true })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(back).not.toHaveBeenCalled()
  })

  it('closes an open role=menu through a window keydown listener (PageTree-like)', () => {
    const onKey = vi.fn((e: KeyboardEvent) => { if (e.key === 'Escape') menu.remove() })
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.appendChild(menu)
    window.addEventListener('keydown', onKey)
    installAndroidBack()
    listener()({ canGoBack: true })
    window.removeEventListener('keydown', onKey)
    expect(onKey).toHaveBeenCalledTimes(1)
    expect(onKey.mock.calls[0][0].key).toBe('Escape')
    expect(menu.isConnected).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it('navigates back when canGoBack and nothing is open', () => {
    installAndroidBack()
    listener()({ canGoBack: true })
    expect(back).toHaveBeenCalledTimes(1)
    expect(App.minimizeApp).not.toHaveBeenCalled()
  })

  it('minimizes (never exits) when there is nowhere to go back to', () => {
    installAndroidBack()
    listener()({ canGoBack: false })
    expect(back).not.toHaveBeenCalled()
    expect(App.minimizeApp).toHaveBeenCalledTimes(1)
    expect(App.exitApp).not.toHaveBeenCalled()
  })

  it('does not treat a closed sheet as open', () => {
    render(<ShortcutsSheet open={false} onClose={vi.fn()} />)
    installAndroidBack()
    listener()({ canGoBack: true })
    expect(back).toHaveBeenCalledTimes(1)
  })

})
