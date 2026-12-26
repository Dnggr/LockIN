import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { toMarkdown } from '../../src/account/markdown'
import { parseBackup, readImport } from '../../src/account/readImport'
import { hasUnknownContent } from '../../src/notes/noteExtensions'
import { imageIds, imagePath, isImageData, toBytes, toDataUrl } from '../../src/notes/imageData'
import { versionSummary } from '../../src/notes/versionSummary'

const BYTES = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256)
const DATA = toDataUrl(BYTES, 'image/webp')
const pic = (imageId: string, alt?: string) => ({ type: 'noteImage', attrs: { imageId, alt: alt ?? null, width: 1, height: 1 } })
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const doc = (...content: object[]) => JSON.stringify({ type: 'doc', content })

it('turns bytes into a stored picture and back', () => {
  expect(isImageData(DATA)).toBe(true)
  expect(toBytes(DATA)).toEqual(BYTES)
})
it.each(['data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 'https://a.b/c.png', 'javascript:1', '', null, 5])('does not take %j for a picture', (v) =>
  expect(isImageData(v)).toBe(false))
it('finds pictures anywhere in a note', () => {
  expect(imageIds(doc(p('x'), pic('a'), { type: 'blockquote', content: [pic('b')] }))).toEqual(['a', 'b'])
  expect(imageIds('"noteImage"{')).toEqual([])
  expect(imageIds(undefined)).toEqual([])
})
it('is content this version knows', () => expect(hasUnknownContent(doc(pic('a')))).toBe(false))

describe('Markdown', () => {
  it('points at the exported file, or only names the picture', () => {
    const c = doc(p('one'), pic('a', 'My ]cat'), p('two'))
    expect(toMarkdown(c, undefined, undefined, (id) => `../${imagePath(id, 'image/jpeg')}`)).toBe('one\n\n![My  cat](../images/a.jpg)\n\ntwo\n')
    expect(toMarkdown(c)).toBe('one\n\n[My  cat]\n\ntwo\n')
  })
})

it('names a picture as the change in the history', () => {
  expect(versionSummary(doc(p('a'), pic('1')), doc(p('a')))).toBe('Added: picture')
  expect(versionSummary(doc(p('a')), doc(p('a'), pic('1')))).toBe('Removed: picture')
  expect(versionSummary(doc(pic('1')), undefined)).toBe('Picture')
})

describe('reading a backup', () => {
  const json = (images: object[]) => JSON.stringify({ pages: [{ id: 'n', content: doc(pic('a')) }], tasks: [], images })
  const file = (name: string, files: Record<string, Uint8Array>) => {
    const bytes = zipSync(files)
    return Object.assign(new File([bytes as BlobPart], name), { arrayBuffer: async () => bytes.slice().buffer })
  }
  it('puts the picture files back into the pictures', async () => {
    const zip = file('b.zip', { 'data.json': strToU8(json([{ id: 'a', type: 'image/webp', width: 3, file: 'images/a.webp' }])), 'images/a.webp': BYTES })
    const found = await readImport([zip])
    expect(found.kind === 'backup' && found.data.images).toEqual([{ id: 'a', type: 'image/webp', width: 3, data: DATA }])
    expect(found.skipped).toBe(0)
  })
  it('leaves out a picture whose file is missing or not one, and an older backup has none', () => {
    expect(parseBackup(json([{ id: 'a', type: 'image/webp', file: 'images/a.webp' }, { id: 'b', data: 'data:text/html;base64,AAAA' }]))).toMatchObject({ skipped: 2, data: { images: [] } })
    expect(parseBackup(JSON.stringify({ pages: [], tasks: [] }))).toMatchObject({ skipped: 0, data: { images: [] } })
  })
  it('does not take pictures of other apps for text', async () => {
    const found = await readImport([file('notes.zip', { 'a.md': strToU8('hi'), 'images/x.png': BYTES })])
    expect(found).toMatchObject({ kind: 'markdown', files: [{ path: 'a.md' }], pictures: new Map([['images/x.png', BYTES]]), skipped: 0 })
  })
})
