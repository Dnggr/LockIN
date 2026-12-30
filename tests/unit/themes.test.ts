import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyTheme, getTheme, initTheme, THEMES, toggleTheme } from '../../src/layout/theme'

const css = readFileSync('src/themes.css', 'utf8')
const vars = (id: string): Record<string, string> => {
  const block = new RegExp(`\\[data-theme="${id}"\\] \\{([^}]*)\\}`).exec(css)
  if (!block) throw new Error(`no ${id} in themes.css`)
  return Object.fromEntries([...block[1].matchAll(/--color-([a-z]+(?:-\d+)?): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))
}
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
// [text, background] as the screens pair them.
const DARK_PAIRS = [
  ['neutral-100', 'neutral-950'], ['neutral-100', 'neutral-800'], ['neutral-300', 'neutral-900'], ['neutral-400', 'neutral-950'],
  ['neutral-400', 'neutral-900'], ['neutral-400', 'neutral-800'], ['neutral-500', 'neutral-950'], ['neutral-500', 'neutral-900'],
  ['blue-400', 'neutral-950'], ['blue-400', 'neutral-800'], ['blue-300', 'neutral-950'], ['blue-300', 'blue-950'],
  ['neutral-100', 'blue-950'], ['white', 'blue-600'], ['white', 'blue-500'], ['red-400', 'neutral-950'], ['red-400', 'neutral-900'],
]
const LIGHT_PAIRS = [
  ['neutral-900', 'white'], ['neutral-900', 'neutral-200'], ['neutral-600', 'neutral-50'], ['neutral-600', 'neutral-200'],
  ['neutral-500', 'white'], ['neutral-500', 'neutral-50'], ['neutral-500', 'neutral-100'], ['blue-600', 'white'],
  ['blue-700', 'neutral-200'], ['blue-700', 'blue-50'], ['white', 'blue-600'], ['white', 'blue-500'], ['red-600', 'white'], ['red-600', 'neutral-50'],
]
const own = THEMES.filter((t) => t.id !== 'dark' && t.id !== 'light')

beforeEach(() => localStorage.clear())
afterEach(() => { delete window.lockin; delete document.documentElement.dataset.theme })

describe.each(own)('$label', ({ id, dark, page, bar, text, accent }) => {
  const v = { white: '#ffffff', 'red-400': '#ff6467', ...vars(id) }
  it.each(dark ? DARK_PAIRS : LIGHT_PAIRS)('%s can be read on %s', (fg, bg) => {
    expect(v[fg as keyof typeof v], fg).toBeDefined()
    expect(contrast(v[fg as keyof typeof v], v[bg as keyof typeof v])).toBeGreaterThanOrEqual(4.5)
  })
  it('has the same colors in its preview as on the page', () => {
    const at = (n: string) => (v as Record<string, string>)[n]
    expect([page, bar, text, accent]).toEqual(dark
      ? [at('neutral-950'), at('neutral-900'), at('neutral-100'), at('blue-600')]
      : [at('white'), at('neutral-100'), at('neutral-900'), at('blue-600')])
  })
})

it('a theme is stored, painted and shown on the window buttons', () => {
  const setTitleBar = vi.fn()
  window.lockin = { setTitleBar } as unknown as typeof window.lockin
  applyTheme('nord')
  expect(getTheme()).toBe('nord')
  expect(document.documentElement.dataset.theme).toBe('nord')
  expect(document.documentElement).toHaveClass('dark')
  expect(setTitleBar).toHaveBeenLastCalledWith('#343b49', '#eceff4')
  applyTheme('sepia')
  expect(document.documentElement).not.toHaveClass('dark')
  expect(document.documentElement.style.colorScheme).toBe('light')
  document.documentElement.dataset.theme = ''
  initTheme()
  expect(document.documentElement.dataset.theme).toBe('sepia')
})

it('the toggle goes to the other side and back to the theme it left', () => {
  applyTheme('nord')
  toggleTheme()
  expect(getTheme()).toBe('light')
  toggleTheme()
  expect(getTheme()).toBe('nord')
  applyTheme('sepia')
  toggleTheme()
  expect(getTheme()).toBe('dark')
  toggleTheme()
  expect(getTheme()).toBe('sepia')
})
