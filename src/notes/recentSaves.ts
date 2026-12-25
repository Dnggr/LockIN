import type { Page } from './pageModel'

/**
 * What was just saved, until the note list shows it. The list can lag a save, and can even deliver an older copy
 * after it (the server confirming an earlier write). A note opened from that old copy and typed in would save the
 * old title or text over the new one.
 */
type Fields = Partial<Page>
interface Entry { fields: Fields; at: number; timer: ReturnType<typeof setTimeout> }

/** Normally the list catches up within a second. After this the list is believed whatever it says, e.g. when another device's change came first. */
export const RECENT_SAVE_MS = 10_000

const recent = new Map<string, Entry>()
let changed: () => void = () => {}

/** The list to tell when a save or an expiry changes what it should show. */
export function onRecentSaves(cb: () => void): () => void {
  changed = cb
  return () => {
    if (changed === cb) changed = () => {}
    for (const e of recent.values()) clearTimeout(e.timer)
    recent.clear()
  }
}

export function rememberSave(id: string, fields: Fields, at: number): void {
  const before = recent.get(id)
  if (before) clearTimeout(before.timer)
  const entry: Entry = {
    fields: { ...before?.fields, ...fields },
    at,
    timer: setTimeout(() => {
      recent.delete(id)
      changed()
    }, RECENT_SAVE_MS),
  }
  recent.set(id, entry)
  changed()
}

/** The list with recent saves in it. An entry goes once the list holds it: from then on every change is news. */
export function withRecentSaves(pages: Page[]): Page[] {
  if (recent.size === 0) return pages
  return pages.map((p) => {
    const e = recent.get(p.id)
    if (!e) return p
    const shown = (Object.keys(e.fields) as (keyof Page)[]).every((k) => p[k] === e.fields[k])
    if (!shown) return { ...p, ...e.fields }
    if (p.updatedAt >= e.at) {
      clearTimeout(e.timer)
      recent.delete(p.id)
    }
    return p
  })
}
