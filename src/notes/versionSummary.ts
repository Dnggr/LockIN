import { plainText, type TitleOf } from './searchModel'

const MAX = 200

/** Non-empty trimmed lines of a TipTap doc, in order. Invalid or empty content has none. */
function linesOf(content: string, titleOf?: TitleOf): string[] {
  return plainText(content, titleOf)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
}

/** Lines of `a` that `b` does not account for, counting repeats. */
function missingFrom(a: string[], b: string[]): string[] {
  const left = new Map<string, number>()
  for (const l of b) left.set(l, (left.get(l) ?? 0) + 1)
  const out: string[] = []
  for (const l of a) {
    const n = left.get(l) ?? 0
    if (n > 0) left.set(l, n - 1)
    else out.push(l)
  }
  return out
}

/**
 * One line saying what changed from the next older version. `older` is undefined for the oldest version.
 * Invalid content counts as an empty note.
 */
export function versionSummary(content: string, older: string | undefined, titleOf?: TitleOf): string {
  const lines = linesOf(content, titleOf)
  if (lines.length === 0) return 'Empty note'
  if (older === undefined) return lines[0].slice(0, MAX)
  const before = linesOf(older, titleOf)
  const added = missingFrom(lines, before)
  const removed = missingFrom(before, lines)
  if (added.length > 0 && removed.length > 0) return `Changed: ${added[0].slice(0, MAX)}`
  if (added.length > 0) return `Added: ${added[0].slice(0, MAX)}`
  if (removed.length > 0) return `Removed: ${removed[0].slice(0, MAX)}`
  return 'Formatting or order only'
}
