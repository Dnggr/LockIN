import { collection, doc, serverTimestamp, setDoc, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import { contentBytes, NOTE_LIMIT_BYTES, orderBetween, type Page } from '../notes/pageModel'
import { createPage, savePage } from '../notes/pagesRepo'
import type { NoteTemplate } from './noteTemplates'

export type { RepoCtx }

export const TEMPLATE_TOO_LARGE = 'Template is too large.'
export const TEMPLATE_NAME_MAX = 100

const templateRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'templates', id)
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })

export function toTemplate(snap: QueryDocumentSnapshot): NoteTemplate {
  const d = snap.data({ serverTimestamps: 'none' })
  return {
    id: snap.id,
    name: typeof d.name === 'string' ? d.name : '',
    content: typeof d.content === 'string' ? d.content : '',
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

export function createTemplate(ctx: RepoCtx, input: { name: string; content: string }): string | typeof TEMPLATE_TOO_LARGE {
  if (contentBytes(input.content) > NOTE_LIMIT_BYTES) return TEMPLATE_TOO_LARGE
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'templates'))
  const now = Date.now()
  const name = input.name.trim().slice(0, TEMPLATE_NAME_MAX) || 'Untitled'
  ctx.run(() => setDoc(ref, { name, content: input.content, createdAt: now, deletedAt: null, ...stamp() }))
  return ref.id
}

function setDeletedAt(ctx: RepoCtx, id: string, deletedAt: number | null): void {
  const ref = templateRef(ctx, id)
  ctx.run(() => setDoc(ref, { deletedAt, ...stamp() }, { merge: true }))
}
export const trashTemplate = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, Date.now())
export const restoreTemplate = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, null)

/** Creates a root page after the last live root, titled with the template name, holding its content. */
export function useTemplate(ctx: RepoCtx, t: NoteTemplate, rootPages: Page[]): string {
  const orders = rootPages.filter((p) => p.parentId === null && p.deletedAt === null).map((p) => p.order)
  const last = orders.length ? Math.max(...orders) : null
  const id = createPage(ctx, { parentId: null, order: orderBetween(last, null), title: t.name })
  savePage(ctx, id, { content: t.content })
  return id
}
