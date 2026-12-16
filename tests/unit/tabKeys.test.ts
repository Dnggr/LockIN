import { describe, expect, it } from 'vitest'
import { tabKeys } from '../../src/ui/tabKeys'

const k = (key: string) => ({ key }) as KeyboardEvent
describe('tabKeys', () => {
  it('moves and wraps', () => {
    expect(tabKeys(k('ArrowRight'), 0, 3)).toBe(1)
    expect(tabKeys(k('ArrowRight'), 2, 3)).toBe(0)
    expect(tabKeys(k('ArrowLeft'), 0, 3)).toBe(2)
    expect(tabKeys(k('ArrowLeft'), 2, 3)).toBe(1)
    expect(tabKeys(k('Home'), 2, 3)).toBe(0)
    expect(tabKeys(k('End'), 0, 3)).toBe(2)
    expect(tabKeys(k('a'), 0, 3)).toBeNull()
  })

  it('ignores modified keys so browser shortcuts still work', () => {
    for (const m of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
      for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
        expect(tabKeys({ key, [m]: true }, 0, 3)).toBeNull()
      }
    }
  })
})
