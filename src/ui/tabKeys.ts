/** WAI-ARIA tabs keyboard model: the index to move to for a keydown, or null if the key is not a tab key. */
export function tabKeys(e: { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, index: number, count: number): number | null {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null
  switch (e.key) {
    case 'ArrowRight': return (index + 1) % count
    case 'ArrowLeft': return (index - 1 + count) % count
    case 'Home': return 0
    case 'End': return count - 1
    default: return null
  }
}
