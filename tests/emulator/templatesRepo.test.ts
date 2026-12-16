// @vitest-environment node
import { collection, doc, getDocFromServer, getDocsFromServer } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import type { Page } from '../../src/notes/pageModel'
import { BUILTIN_NOTE_TEMPLATES } from '../../src/templates/noteTemplates'
import { createTemplate, restoreTemplate, TEMPLATE_TOO_LARGE, trashTemplate, useTemplate } from '../../src/templates/templatesRepo'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

type Dev = Awaited<ReturnType<typeof openDevice>>
const ref = (d: Dev, col: string, id: string) => doc(d.db, 'users', d.uid, col, id)

describe('templatesRepo', () => {
  it('creates, trashes and restores a template', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('tpl'), true)
    const id = createTemplate(d.ctx, { name: ' Mine ', content: '{"type":"doc"}' })
    expect(id).not.toBe(TEMPLATE_TOO_LARGE)
    await d.flush()
    let data = (await getDocFromServer(ref(d, 'templates', id))).data()!
    expect(data).toMatchObject({ name: 'Mine', content: '{"type":"doc"}', deletedAt: null })
    expect(typeof data.createdAt).toBe('number')
    expect(data.syncedAt).toBeDefined()
    trashTemplate(d.ctx, id)
    await d.flush()
    expect(typeof (await getDocFromServer(ref(d, 'templates', id))).data()!.deletedAt).toBe('number')
    restoreTemplate(d.ctx, id)
    await d.flush()
    data = (await getDocFromServer(ref(d, 'templates', id))).data()!
    expect(data.deletedAt).toBeNull()
    expect(data.name).toBe('Mine')
  })

  it('refuses an oversized template and writes nothing', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('tplbig'), true)
    expect(createTemplate(d.ctx, { name: 'Big', content: 'x'.repeat(500_001) })).toBe(TEMPLATE_TOO_LARGE)
    await d.flush()
    expect((await getDocsFromServer(collection(d.db, 'users', d.uid, 'templates'))).size).toBe(0)
  })

  it('useTemplate creates a root page after the last root with the template name and content', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('tpluse'), true)
    const roots = [{ id: 'r', title: 'R', content: '', parentId: null, order: 4000, updatedAt: 0, syncedAt: null, deletedAt: null }] as Page[]
    const t = BUILTIN_NOTE_TEMPLATES[0]
    const pageId = useTemplate(d.ctx, t, roots)
    await d.flush()
    const data = (await getDocFromServer(ref(d, 'pages', pageId))).data()!
    expect(data).toMatchObject({ title: 'Meeting notes', content: t.content, parentId: null, order: 5000, deletedAt: null })
  })
})
