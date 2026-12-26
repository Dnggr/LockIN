import { Capacitor } from '@capacitor/core'
import type { Node } from '../notes/docBuilder'
import { prepareImage, saveImage } from '../notes/imagesRepo'
import { createRootPage } from '../notes/newPage'
import { savePage } from '../notes/pagesRepo'
import { usePagesStore } from '../notes/pagesStore'
import { showToast } from '../ui/toast'
import type { Shared } from './incoming'

const URL_RE = /https?:\/\/[^\s<>"]+/g
/** Far under what a note holds, whatever the text is made of. */
const MAX_TEXT = 100_000
const MAX_TITLE = 80

/** A line of text with its web addresses as links. Punctuation after an address is not part of it. */
export function linkLine(line: string): Node {
  const content: object[] = []
  const add = (text: string, href?: string) => {
    if (text) content.push({ type: 'text', text, ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}) })
  }
  let at = 0
  for (const m of line.matchAll(URL_RE)) {
    let url = m[0].replace(/[.,;:!?'\]]+$/, '')
    if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1)
    add(line.slice(at, m.index))
    add(url, url)
    at = m.index + url.length
  }
  add(line.slice(at))
  return { type: 'paragraph', ...(content.length ? { content: content as Node[] } : {}) }
}

/** What the sender calls it, else its first words, else the website, else what it is. */
export function sharedTitle({ title, text, pictures }: Pick<Shared, 'title' | 'text' | 'pictures'>): string {
  const subject = title.replace(/\s+/g, ' ').trim()
  if (subject) return subject.slice(0, 200)
  const words = (text.replace(URL_RE, ' ').split('\n').find((l) => l.trim() !== '') ?? '').replace(/\s+/g, ' ').trim()
  if (words) return words.length > MAX_TITLE ? `${words.slice(0, MAX_TITLE).replace(/\s+\S*$/, '')}…` : words
  const url = text.match(URL_RE)?.[0]
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch { /* not an address after all */ }
  }
  return pictures.length > 1 ? 'Shared pictures' : pictures.length === 1 ? 'Shared picture' : 'Shared note'
}

/** Makes the note and returns its id. */
export async function addShared(item: Shared): Promise<string> {
  const { ctx } = usePagesStore.getState()
  const content: Node[] = []
  let failed = item.failed
  for (const path of item.pictures) {
    try {
      const res = await fetch(Capacitor.convertFileSrc(path))
      if (!res.ok) throw new Error(`picture: ${res.status}`)
      const image = await prepareImage(await res.blob())
      content.push({ type: 'noteImage', attrs: { imageId: saveImage(ctx(), image), width: image.width, height: image.height } })
    } catch (err) {
      console.error('Adding a shared picture failed', err)
      failed++
    }
  }
  const text = item.text.replace(/\r\n?/g, '\n').slice(0, MAX_TEXT).trim()
  if (text) content.push(...text.split('\n').map(linkLine))
  content.push({ type: 'paragraph' })
  const id = createRootPage(sharedTitle(item))
  savePage(ctx(), id, { content: JSON.stringify({ type: 'doc', content }) })
  showToast(failed > 0 ? `Added to LockIN, without ${failed === 1 ? 'a picture' : `${failed} pictures`} that could not be read` : 'Added to LockIN')
  return id
}
