import { collection, doc, serverTimestamp } from 'firebase/firestore'
import { imageIds } from '../notes/imageData'
import { prepareImage, saveImage } from '../notes/imagesRepo'
import { buildTree } from '../notes/pageModel'
import { usePagesStore } from '../notes/pagesStore'
import type { RepoCtx } from '../sync/collectionSync'
import { todayStr } from '../tasks/dates'
import { commit, sizeOf, toBatches, type Write } from './batches'
import { notesFromFiles } from './fromMarkdown'
import type { MarkdownResult, Pictures, TextFile } from './importTypes'

interface Placed { id: string; width: number; height: number }

/** Links between the imported notes hold their temporary keys, and pictures their paths: give them the real ids. */
function withIds(content: string, idOf: ReadonlyMap<string, string>, placed: ReadonlyMap<string, Placed>): string {
  return JSON.stringify(JSON.parse(content, (_key, v: unknown) => {
    const n = v as { type?: string; attrs?: { pageId?: string; imageId?: string; alt?: string | null } } | null
    if (n?.type === 'noteImage' && n.attrs?.imageId !== undefined) {
      const { imageId: path, alt } = n.attrs
      const picture = placed.get(path)
      if (picture) return { ...n, attrs: { ...n.attrs, imageId: picture.id, width: picture.width, height: picture.height } }
      return { type: 'paragraph', content: [{ type: 'text', text: `[${alt || path.slice(path.lastIndexOf('/') + 1)}]` }] }
    }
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
  pictures: Pictures = new Map(),
): Promise<MarkdownResult> {
  const { pages } = usePagesStore.getState()
  const live = new Map(pages.filter((p) => p.deletedAt === null && p.title !== '').map((p) => [p.title.trim().toLowerCase(), p.id]))
  const { notes, failed } = await notesFromFiles(files, (title) => live.get(title.trim().toLowerCase()) ?? null, onProgress, pictures.keys())
  if (notes.length === 0) return { added: 0, failed, picturesFailed: 0, openId: null }

  // One at a time: a large photo takes a lot of memory while it is made smaller. Shown twice, it is stored once.
  const shown = [...new Set(notes.flatMap((n) => imageIds(n.content)))]
  const placed = new Map<string, Placed>()
  for (const [i, path] of shown.entries()) {
    try {
      const image = await prepareImage(new Blob([pictures.get(path)! as Uint8Array<ArrayBuffer>]))
      placed.set(path, { id: saveImage(ctx, image), width: image.width, height: image.height })
    } catch (err) {
      console.error('Adding a picture failed', err)
    }
    onProgress?.(files.length + i + 1, files.length + shown.length)
    await pause()
  }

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
    writes.push(write(idOf.get(n.key)!, parentId, place(parentId), n.title, withIds(n.content, idOf, placed)))
  }
  for (const batch of toBatches(writes)) {
    ctx.run(() => commit(ctx.db, batch))
    await pause() // the window can paint between large batches
  }
  return { added: notes.length, failed, picturesFailed: shown.length - placed.size, openId: top ?? idOf.get(notes[0].key)! }
}
