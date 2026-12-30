import { cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useGlide } from '../../src/ui/useGlide'

const animate = vi.fn()
function List({ ids, scope, still }: { ids: string[]; scope?: string; still?: () => boolean }) {
  const box = useRef<HTMLUListElement>(null)
  useGlide(box, 'data-row', { scope, still })
  return <ul ref={box}>{ids.map((id) => <li key={id} data-row={id} />)}</ul>
}
/** Every row is 20 px high, in order. */
beforeEach(() => {
  document.documentElement.dataset.motion = 'on'
  animate.mockClear()
  const p = HTMLElement.prototype as unknown as Record<string, unknown>
  p.animate = function (this: HTMLElement, frames: Keyframe[]) { animate(this.dataset.row, frames[0].transform) }
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.row ? [...this.parentElement!.children].indexOf(this) * 20 : 0
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete (HTMLElement.prototype as unknown as Record<string, unknown>).animate; delete document.documentElement.dataset.motion })

it('a new row slides in and the ones it pushes glide; the first look moves nothing', () => {
  const { rerender } = render(<List ids={['a', 'b']} />)
  expect(animate).not.toHaveBeenCalled()
  rerender(<List ids={['a', 'new', 'b']} />)
  expect(animate.mock.calls).toEqual([['new', 'translateY(-8px)'], ['b', 'translate(0px, -20px)']])
})
it('rows that swap glide from where they were', () => {
  const { rerender } = render(<List ids={['a', 'b']} />)
  rerender(<List ids={['b', 'a']} />)
  expect(animate.mock.calls).toEqual([['b', 'translate(0px, 20px)'], ['a', 'translate(0px, -20px)']])
})
it('nothing moves for a loaded list, another list, a drop by hand, or without full motion', () => {
  const { rerender } = render(<List ids={['a']} />)
  rerender(<List ids={['a', 'b', 'c', 'd', 'e']} />)
  rerender(<List ids={['e', 'a']} scope="other" />)
  rerender(<List ids={['a', 'e']} scope="other" still={() => true} />)
  document.documentElement.dataset.motion = 'reduced'
  rerender(<List ids={['e', 'a']} scope="other" />)
  expect(animate).not.toHaveBeenCalled()
})
