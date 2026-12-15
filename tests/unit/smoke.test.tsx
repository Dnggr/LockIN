import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from '../../src/App'

test('dark is the default theme', () => {
  render(<App />)
  expect(document.documentElement).toHaveClass('dark')
})
