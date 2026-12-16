import { collection, doc, serverTimestamp, setDoc, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import type { Quote } from './motivationModel'

export type { RepoCtx }

export const QUOTE_TEXT_MAX = 500
export const QUOTE_AUTHOR_MAX = 100

const quoteRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'quotes', id)
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })

export function toQuote(snap: QueryDocumentSnapshot): Quote {
  const d = snap.data({ serverTimestamps: 'none' })
  return {
    id: snap.id,
    text: typeof d.text === 'string' ? d.text : '',
    author: typeof d.author === 'string' ? d.author : '',
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

export function createQuote(ctx: RepoCtx, input: { text: string; author: string }): string {
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'quotes'))
  const now = Date.now()
  ctx.run(() =>
    setDoc(ref, {
      text: input.text.trim().slice(0, QUOTE_TEXT_MAX),
      author: input.author.trim().slice(0, QUOTE_AUTHOR_MAX),
      createdAt: now,
      deletedAt: null,
      ...stamp(),
    }),
  )
  return ref.id
}

function setDeletedAt(ctx: RepoCtx, id: string, deletedAt: number | null): void {
  const ref = quoteRef(ctx, id)
  ctx.run(() => setDoc(ref, { deletedAt, ...stamp() }, { merge: true }))
}
export const trashQuote = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, Date.now())
export const restoreQuote = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, null)
