export const WRITES_KEY = 'lockin.localWrites'

export const localWrites = (): number => Number(localStorage.getItem(WRITES_KEY)) || 0

/** Counts writes since the last tidy-up (see compact.ts). */
export function countLocalWrite(): void {
  localStorage.setItem(WRITES_KEY, String(localWrites() + 1))
}
