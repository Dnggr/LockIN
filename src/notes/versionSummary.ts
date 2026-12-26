import { imageIds } from './imageData'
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

/** The edited line from the word where it starts to differ, so edits late in a long paragraph do not all read the same. */
function changed(from: string, to: string): string {
  let i = 0
  while (i < to.length && i < from.length && to[i] === from[i]) i++
  if (i === to.length) return `Removed: …${fromWord(from, i).slice(0, MAX)}`
  return `Changed: ${i < KEEP ? to.slice(0, MAX) : `…${fromWord(to, i).slice(0, MAX)}`}`
}

/** Up to this many equal characters at the start, the whole line is short enough to show. */
const KEEP = 15

const fromWord = (line: string, i: number) => (line[i] === ' ' ? line.slice(i + 1) : line.slice(line.lastIndexOf(' ', i - 1) + 1))

/**
 * One line saying what changed from the next older version. `older` is undefined for the oldest version.
 * Invalid content counts as an empty note.
 */
export function versionSummary(content: string, older: string | undefined, titleOf?: TitleOf): string {
  const lines = linesOf(content, titleOf)
  const pics = imageIds(content)
  if (lines.length === 0) return pics.length > 0 ? 'Picture' : 'Empty note'
  if (older === undefined) return lines[0].slice(0, MAX)
  const before = linesOf(older, titleOf)
  const added = missingFrom(lines, before)
  const removed = missingFrom(before, lines)
  if (added.length > 0 && removed.length > 0) return changed(removed[0], added[0])
  if (added.length > 0) return `Added: ${added[0].slice(0, MAX)}`
  if (removed.length > 0) return `Removed: ${removed[0].slice(0, MAX)}`
  const picsBefore = imageIds(older)
  if (missingFrom(pics, picsBefore).length > 0) return 'Added: picture'
  if (missingFrom(picsBefore, pics).length > 0) return 'Removed: picture'
  return 'Formatting or order only'
}
