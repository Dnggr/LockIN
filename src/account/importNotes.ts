import { collection, doc, serverTimestamp } from 'firebase/firestore'
import { buildTree } from '../notes/pageModel'
import { usePagesStore } from '../notes/pagesStore'
import type { RepoCtx } from '../sync/collectionSync'
import { todayStr } from '../tasks/dates'
import { commit, sizeOf, toBatches, type Write } from './batches'
import { notesFromFiles } from './fromMarkdown'
import type { MarkdownResult, TextFile } from './importTypes'

/** Links between the imported notes hold their temporary keys: give them the real ids. */
function withIds(content: string, idOf: ReadonlyMap<string, string>): string {
  return JSON.stringify(JSON.parse(content, (_key, v: unknown) => {
    const n = v as { type?: string; attrs?: { pageId?: string } } | null
    const id = n?.type === 'noteLink' && n.attrs?.pageId !== undefined ? idOf.get(n.attrs.pageId) : undefined
    return id === undefined ? v : { ...n, attrs: { ...n!.attrs, pageId: id } }
  }))
}

const pause = () => new Promise((r) => setTimeout(r, 0))

/** Adds the files as new notes. Works offline: the writes queue like any other edit, so none is waited for. */
export async function importMarkdown(
  ctx: RepoCtx,
  files: TextFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<MarkdownResult> {
  const { pages } = usePagesStore.getState()
  const live = new Map(pages.filter((p) => p.deletedAt === null && p.title !== '').map((p) => [p.title.trim().toLowerCase(), p.id]))
  const { notes, failed } = await notesFromFiles(files, (title) => live.get(title.trim().toLowerCase()) ?? null, onProgress)
  if (notes.length === 0) return { added: 0, failed, openId: null }

  const col = collection(ctx.db, 'users', ctx.uid, 'pages')
  const idOf = new Map(notes.map((n) => [n.key, doc(col).id]))
  const roots = buildTree(pages)
  const now = Date.now()
  const write = (id: string, parentId: string | null, order: number, title: string, content: string): Write => {
    const data = { title, content, parentId, order, deletedAt: null, updatedAt: now, syncedAt: serverTimestamp() }
    return { ref: doc(col, id), data, bytes: sizeOf({ title, content }) }
  }

  const nextOrder = new Map<string | null, number>([[null, Math.max(0, ...roots.map((r) => r.page.order))]])
  const place = (parentId: string | null) => {
    const order = (nextOrder.get(parentId) ?? 0) + 1000
    nextOrder.set(parentId, order)
    return order
  }
  const writes: Write[] = []
  // Several notes stay together, so an import can be looked over, or trashed, as one.
  const top = notes.length > 1 ? doc(col).id : null
  if (top) writes.push(write(top, null, place(null), `Imported ${todayStr()}`, ''))
  for (const n of notes) {
    const parentId = n.parentKey === null ? top : idOf.get(n.parentKey) ?? top
    writes.push(write(idOf.get(n.key)!, parentId, place(parentId), n.title, withIds(n.content, idOf)))
  }
  for (const batch of toBatches(writes)) {
    ctx.run(() => commit(ctx.db, batch))
    await pause() // the window can paint between large batches
  }
  return { added: notes.length, failed, openId: top ?? idOf.get(notes[0].key)! }
}
