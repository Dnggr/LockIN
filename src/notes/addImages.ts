import type { Editor } from '@tiptap/react'
import { showToast } from '../ui/toast'
import { prepareImage, saveImage } from './imagesRepo'
import { usePagesStore } from './pagesStore'

/** The pictures among pasted or dropped files. Text that comes with a picture of itself (Word, Excel) stays text. */
export function pictures(data: DataTransfer | null): File[] {
  if (!data || data.getData('text/plain') !== '') return []
  return [...data.files].filter((f) => f.type.startsWith('image/'))
}

/** Stores each picture and puts it in the note, at `pos` or at the cursor. */
export async function addImages(editor: Editor, files: File[], pos?: number): Promise<void> {
  let failed = 0
  for (const file of files) {
    try {
      const image = await prepareImage(file)
      // The note was closed while the picture was being shrunk.
      if (editor.isDestroyed || !editor.isEditable) return
      const node = { type: 'noteImage', attrs: { imageId: saveImage(usePagesStore.getState().ctx(), image), width: image.width, height: image.height } }
      const at = pos === undefined ? editor.state.selection.to : Math.min(pos, editor.state.doc.content.size)
      const $at = editor.state.doc.resolve(at)
      const empty = $at.parent.isTextblock && $at.parent.content.size === 0
      // An empty line becomes the picture; otherwise it goes after the block the cursor is in.
      const where = empty ? { from: $at.before(), to: $at.after() } : $at.depth > 0 ? $at.after() : at
      const start = typeof where === 'number' ? where : where.from
      // Always a line to go on writing in.
      const next = editor.state.doc.nodeAt(typeof where === 'number' ? where : where.to)
      editor.chain().insertContentAt(where, next?.isTextblock ? [node] : [node, { type: 'paragraph' }]).setTextSelection(start + 2).focus().run()
      if (pos !== undefined) pos = start + 1
    } catch (err) {
      console.error('Adding a picture failed', err)
      failed++
    }
  }
  if (failed > 0) showToast(failed === 1 ? 'That picture could not be read' : `${failed} pictures could not be read`)
}
