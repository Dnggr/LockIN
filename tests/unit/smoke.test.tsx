import { beforeEach, expect, test } from 'vitest'
import { applyTheme, getTheme, initTheme, THEME_KEY } from '../../src/layout/theme'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
})

test('dark is the default theme', () => {
  initTheme()
  expect(getTheme()).toBe('dark')
  expect(document.documentElement).toHaveClass('dark')
})

test('light is stored under lockin.theme and removes dark', () => {
  applyTheme('light')
  expect(localStorage.getItem(THEME_KEY)).toBe('light')
  expect(document.documentElement).not.toHaveClass('dark')
  initTheme()
  expect(document.documentElement).not.toHaveClass('dark')
})

test('color-scheme follows the theme, including system and runtime switches', () => {
  const html = document.documentElement
  applyTheme('light')
  expect(html.style.colorScheme).toBe('light')
  applyTheme('dark')
  expect(html.style.colorScheme).toBe('dark')
  initTheme()
  expect(html.style.colorScheme).toBe('dark')
  const orig = window.matchMedia
  try {
    window.matchMedia = (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    applyTheme('system')
    expect(html.style.colorScheme).toBe('light')
  } finally {
    window.matchMedia = orig
  }
})

test('an unknown stored value falls back to dark', () => {
  localStorage.setItem(THEME_KEY, 'neon')
  initTheme()
  expect(getTheme()).toBe('dark')
  expect(document.documentElement).toHaveClass('dark')
})

test('system follows the OS preference', () => {
  const orig = window.matchMedia
  const mq = (matches: boolean) =>
    (() => ({ matches, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  try {
    window.matchMedia = mq(false)
    applyTheme('system')
    expect(document.documentElement).not.toHaveClass('dark')
    window.matchMedia = mq(true)
    applyTheme('system')
    expect(document.documentElement).toHaveClass('dark')
  } finally {
    window.matchMedia = orig
  }
})
