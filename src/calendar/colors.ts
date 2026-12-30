/** Event colors. Fixed values, not theme classes: the themes change what blue is. White text on each is at least 4.5:1. */
export const COLORS = {
  tomato: { label: 'Tomato', hex: '#c92a1d' },
  flamingo: { label: 'Flamingo', hex: '#c02a62' },
  tangerine: { label: 'Tangerine', hex: '#b5470b' },
  banana: { label: 'Banana', hex: '#8a6100' },
  sage: { label: 'Sage', hex: '#1d7a55' },
  basil: { label: 'Basil', hex: '#0a6b3b' },
  peacock: { label: 'Peacock', hex: '#0a7391' },
  blueberry: { label: 'Blueberry', hex: '#3a52b5' },
  lavender: { label: 'Lavender', hex: '#5f63b8' },
  grape: { label: 'Grape', hex: '#8322a5' },
  graphite: { label: 'Graphite', hex: '#5a5f66' },
} as const

export type ColorId = keyof typeof COLORS
export const COLOR_IDS = Object.keys(COLORS) as ColorId[]
export const isColor = (v: unknown): v is ColorId => typeof v === 'string' && Object.hasOwn(COLORS, v)
