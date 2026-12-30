import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { loadImage, shownBefore } from './imagesRepo'
import type { ImageData } from './imageData'
import { usePagesStore } from './pagesStore'

function useImage(id: string | null): ImageData | 'loading' | 'offline' | 'gone' {
  const [state, setState] = useState<ImageData | 'loading' | 'offline' | 'gone'>(() => (id ? (shownBefore(id) ?? 'loading') : 'gone'))
  useEffect(() => {
    if (!id) return
    let live = true
    const load = () =>
      void loadImage(usePagesStore.getState().ctx(), id).then(
        (s) => { if (live) setState(s) },
        () => { if (live) setState('gone') },
      )
    load()
    window.addEventListener('online', load)
    return () => {
      live = false
      window.removeEventListener('online', load)
    }
  }, [id])
  return state
}

/** The whole window. A click switches between fitting it and full size; Escape or Close ends it. */
function Viewer({ image, alt, onClose }: { image: ImageData; alt: string; onClose(): void }) {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Picture" className="fixed inset-0 z-50 overflow-auto bg-black/90">
      <div className="grid min-h-full min-w-fit place-items-center">
        <img
          src={image.data}
          alt={alt}
          onClick={() => setFull((f) => !f)}
          className={full ? 'max-w-none cursor-zoom-out' : 'max-h-screen max-w-[100vw] cursor-zoom-in object-contain'}
        />
      </div>
      <button type="button" autoFocus onClick={onClose} className="fixed top-[calc(var(--titlebar-h)+0.75rem)] right-3 rounded bg-neutral-800 px-3 py-2 text-sm text-white hover:bg-neutral-700">
        Close
      </button>
    </div>,
    document.body,
  )
}

const btn = 'rounded bg-neutral-900/85 px-2 py-1 text-sm text-white hover:bg-neutral-700'

export function NoteImageView({ node, selected, editor, deleteNode }: ReactNodeViewProps) {
  const id = (node.attrs.imageId as string | null) ?? null
  const alt = (node.attrs.alt as string | null) || 'Picture'
  const image = useImage(id)
  const [open, setOpen] = useState(false)
  const width = Number(node.attrs.width) || undefined
  const height = Number(node.attrs.height) || undefined
  return (
    <NodeViewWrapper className="relative my-3 w-fit max-w-full" data-drag-handle="">
      {typeof image === 'object' ? (
        <img src={image.data} alt={alt} width={width ?? image.width} height={height ?? image.height} draggable={false}
          onDoubleClick={() => setOpen(true)}
          className={`block h-auto max-w-full rounded ${selected ? 'outline-2 outline-offset-2 outline-blue-500' : ''}`} />
      ) : (
        <div role="img" aria-label={alt} style={{ width, aspectRatio: width && height ? `${width} / ${height}` : undefined }}
          className={`grid min-h-16 max-w-full min-w-48 place-items-center rounded border border-neutral-300 p-3 text-center text-sm text-neutral-500 dark:border-neutral-700 ${selected ? 'outline-2 outline-offset-2 outline-blue-500' : ''}`}>
          {image === 'loading' ? '' : image === 'offline' ? 'This picture is not on this device yet. Connect to the internet to see it.' : 'This picture is gone.'}
        </div>
      )}
      {selected && (
        <div contentEditable={false} className="absolute top-2 right-2 flex gap-1" onMouseDown={(e) => e.preventDefault()}>
          {typeof image === 'object' && <button type="button" onClick={() => setOpen(true)} className={btn}>View</button>}
          {editor.isEditable && <button type="button" onClick={() => { deleteNode(); editor.commands.focus() }} className={btn}>Remove</button>}
        </div>
      )}
      {open && typeof image === 'object' && <Viewer image={image} alt={alt} onClose={() => setOpen(false)} />}
    </NodeViewWrapper>
  )
}
