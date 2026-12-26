import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { NoteImageView } from './NoteImageView'

/** A picture. Only its id is in the note; the picture is a record of its own (see imagesRepo). */
export const NoteImage = Node.create({
  name: 'noteImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-image-id'),
        renderHTML: (a: Record<string, unknown>) => (a.imageId ? { 'data-image-id': a.imageId } : {}),
      },
      alt: { default: null },
      // Known before the picture is read, so the text under it does not jump.
      width: { default: null, parseHTML: (el: HTMLElement) => Number(el.getAttribute('width')) || null },
      height: { default: null, parseHTML: (el: HTMLElement) => Number(el.getAttribute('height')) || null },
    }
  },
  parseHTML() {
    return [{ tag: 'img[data-image-id]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)]
  },
  addNodeView() {
    return ReactNodeViewRenderer(NoteImageView)
  },
})
