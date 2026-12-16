import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Link } from 'react-router'
import { isOnline } from '../sync/index'
import { usePagesStore } from './pagesStore'

/** The title a link shows: the target's current title, `Untitled`, or null when it is gone for good. */
export function useLinkTitle(pageId: string | null): string | null {
  return usePagesStore((s) => {
    const p = s.pages.find((x) => x.id === pageId)
    if (p) return p.deletedAt === null ? p.title || 'Untitled' : null
    // Not in the store: purged, or just not downloaded yet.
    return s.loaded && (s.serverSynced || !isOnline()) ? null : ''
  })
}

export function NoteLinkView({ node }: ReactNodeViewProps) {
  const pageId = (node.attrs.pageId as string | null) ?? null
  const title = useLinkTitle(pageId)
  return (
    <NodeViewWrapper as="span" className="inline" data-note-link="">
      {title === null || pageId === null ? (
        <span contentEditable={false} className="text-neutral-500 line-through dark:text-neutral-500">Missing note</span>
      ) : (
        <Link
          to={`/page/${pageId}`}
          contentEditable={false}
          data-note-link-anchor
          className="rounded bg-blue-500/10 px-1 text-blue-700 no-underline hover:bg-blue-500/20 hover:underline dark:text-blue-300"
        >
          {title === '' ? '…' : title}
        </Link>
      )}
    </NodeViewWrapper>
  )
}
