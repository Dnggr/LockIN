import { beforeEach, expect, it, vi } from 'vitest'
import { usePagesStore } from '../../src/notes/pagesStore'
import { noteText, shareNote } from '../../src/notes/shareNote'
import { useToastStore } from '../../src/ui/toast'

const doc = (...content: object[]) => JSON.stringify({ type: 'doc', content })
const line = doc({ type: 'paragraph', content: [{ type: 'text', text: 'hello' }, { type: 'noteLink', attrs: { pageId: 'a' } }] })

beforeEach(() => usePagesStore.setState({ pages: [{ id: 'a', title: 'Other', deletedAt: null }] as never }))

it('is the title and the text as Markdown, with links by title', () => {
  expect(noteText('Plan', line)).toBe('# Plan\n\nhello[[Other]]\n')
  expect(noteText('', '')).toBe('# Untitled\n')
})

it('copies, and says so', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  await shareNote('Plan', line)
  expect(writeText).toHaveBeenCalledWith('# Plan\n\nhello[[Other]]\n')
  expect(useToastStore.getState().message).toBe('Note copied')
  writeText.mockRejectedValueOnce(new Error('denied'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await shareNote('Plan', line)
  expect(useToastStore.getState().message).toBe('Could not copy the note')
  vi.unstubAllGlobals()
})
