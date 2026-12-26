// @vitest-environment node
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { ImportError } from '../../src/account/importTypes'
import { MAX_IMPORT_BYTES, parseBackup, readImport } from '../../src/account/readImport'

const page = (id: string, o = {}) => ({ id, title: id, content: '', deletedAt: null, ...o })
const backup = (o = {}) => JSON.stringify({ pages: [page('a'), page('b')], tasks: [{ id: 't', title: 'T' }], habits: [{ id: 'h' }], ...o })
const zip = (files: Record<string, string>, name = 'x.zip') =>
  new File([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))) as BlobPart], name)
const text = (name: string, body: string | Uint8Array) => new File([body as BlobPart], name)
const code = async (p: Promise<unknown>) => p.then(() => 'resolved', (e) => (e instanceof ImportError ? e.code : e))

describe('readImport', () => {
  it('knows a LockIN export by its data.json and ignores the Markdown copies in it', async () => {
    const f = await readImport([zip({ 'data.json': backup(), 'notes/a.md': 'x' })])
    expect(f).toMatchObject({ kind: 'backup', counts: { notes: 2, tasks: 1, other: 1 }, skipped: 0 })
  })
  it('also reads data.json alone, and an export unpacked and zipped again', async () => {
    expect((await readImport([text('data.json', backup())])).kind).toBe('backup')
    expect((await readImport([zip({ 'lockin-export/data.json': backup(), '__MACOSX/lockin-export/._data.json': 'x' })])).kind).toBe('backup')
  })
  it('leaves out what was in Trash, tombstones, hours of a missing log, and counts damaged items', () => {
    const b = parseBackup(backup({
      pages: [page('a'), page('trashed', { deletedAt: 5 }), { id: 'gone', purgedAt: 1 }, null, 'x', { title: 'no id' }, page('a/b'), page('__x__')],
      hoursLogs: [{ id: 'l1' }, { id: 'l2', deletedAt: 4 }],
      hoursEntries: [{ id: 'e1', logId: 'l1' }, { id: 'e2', logId: 'l2' }],
    }))!
    expect(b.data.pages.map((p) => p.id)).toEqual(['a'])
    expect(b.data.hoursEntries.map((e) => e.id)).toEqual(['e1'])
    expect(b.skipped).toBe(5)
  })
  it('reads the text files of any other zip with their folders, and counts the rest', async () => {
    const f = await readImport([zip({ 'Vault/A.md': 'a', 'Vault/sub/B.TXT': 'b', 'Vault/pic.png': 'p', 'Vault/doc.pdf': 'd', 'Vault/.obsidian/app.json': '{}', '.DS_Store': 'x', 'data.json': '{"mine":1}' })])
    expect(f).toEqual({ kind: 'markdown', files: [{ path: 'Vault/A.md', text: 'a' }, { path: 'Vault/sub/B.TXT', text: 'b' }], pictures: new Map([['Vault/pic.png', new Uint8Array([112])]]), skipped: 2 })
  })
  it('takes several loose files, with a BOM or UTF-16', async () => {
    const utf16 = new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0])
    const f = await readImport([text('a.md', '\ufeffhey'), text('b.txt', utf16), text('c.pdf', 'x'), text('d.JPG', 'j')])
    expect(f).toEqual({ kind: 'markdown', files: [{ path: 'a.md', text: 'hey' }, { path: 'b.txt', text: 'hi' }], pictures: new Map([['d.JPG', new Uint8Array([106])]]), skipped: 1 })
  })
  it('says what is wrong', async () => {
    expect(await code(readImport([text('x.zip', 'not a zip')]))).toBe('unreadable')
    expect(await code(readImport([text('x.json', '{"a":1}')]))).toBe('unreadable')
    expect(await code(readImport([text('x.pdf', 'x')]))).toBe('unreadable')
    expect(await code(readImport([zip({ 'a.png': 'x' })]))).toBe('empty')
    expect(await code(readImport([text('data.json', '{"pages":[],"tasks":[]}')]))).toBe('empty')
    expect(await code(readImport([zip({ 'data.json': backup() }), text('a.md', 'x')]))).toBe('unreadable')
  })
  it('refuses a zip that unpacks to too much, before unpacking it', async () => {
    const bytes = zipSync({ 'a.md': strToU8('x') }, { level: 0 }) // stored: fflate itself refuses an impossible ratio
    // The unpacked size in the central directory.
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    for (let i = 0; i < bytes.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, MAX_IMPORT_BYTES + 1, true)
    expect(await code(readImport([new File([bytes as BlobPart], 'bomb.zip')]))).toBe('too-large')
    const big = text('a.md', 'x')
    vi.spyOn(big, 'size', 'get').mockReturnValue(MAX_IMPORT_BYTES + 1)
    expect(await code(readImport([big]))).toBe('too-large')
  })
})
