import { Share } from '@capacitor/share'
import { toMarkdown } from '../account/markdown'
import { getPlatform } from '../platform'
import { useTasksStore } from '../tasks/tasksStore'
import { showToast } from '../ui/toast'
import { usePagesStore } from './pagesStore'

/** The note as Markdown, its title as the heading. Pages under it are not included. */
export function noteText(title: string, content: string): string {
  const pages = usePagesStore.getState().pages
  const done = new Map(useTasksStore.getState().tasks.filter((t) => t.deletedAt === null).map((t) => [t.id, t.status === 'done']))
  const body = toMarkdown(content, done, (id) => {
    const p = pages.find((x) => x.id === id)
    return p && p.deletedAt === null ? p.title || 'Untitled' : null
  })
  return `# ${title || 'Untitled'}\n${body && `\n${body}`}`
}

/** On a phone the share sheet; elsewhere the clipboard. */
export async function shareNote(title: string, content: string): Promise<void> {
  const text = noteText(title, content)
  try {
    if (getPlatform() === 'android') await Share.share({ title: title || 'Untitled', text })
    else {
      await navigator.clipboard.writeText(text)
      showToast('Note copied')
    }
  } catch (err) {
    // Closing the share sheet rejects too; that is a choice, not a failure.
    if (err instanceof Error && err.message === 'Share canceled') return
    console.error('Sharing the note failed', err)
    showToast('Could not copy the note')
  }
}
