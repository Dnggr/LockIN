import { expect, it } from 'vitest'
import { labelSide } from '../../src/stats/charts/LineChart'

it('the target label sits above the dashed line unless the series passes through that spot', () => {
  expect(labelSide([150, 150], 40)).toBe('above') // line far below the target
  expect(labelSide([36, 30], 40)).toBe('below') // line at or above the target near the label
  expect(labelSide([], 40)).toBe('above')
  expect(labelSide([36, 46], 40)).toBe('above') // both sides touched: keep the default
})
