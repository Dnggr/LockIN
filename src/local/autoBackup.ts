import { useEffect } from 'react'
import { isLocalMode } from '../firebase/mode'
import { usePagesStore } from '../notes/pagesStore'
import { useTasksStore } from '../tasks/tasksStore'

const FIRST_MS = 30_000
const EVERY_MS = 60 * 60_000

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

/** Writes today's copy unless there is one. Nothing to save writes nothing, so an emptied app never pushes the good copies out. */
export async function backUpOnce(now = Date.now()): Promise<boolean> {
  const bridge = window.lockin
  if (!bridge?.saveBackup || !isLocalMode()) return false
  const { pages, loaded, ctx } = usePagesStore.getState()
  if (!loaded) return false
  const live = (x: { deletedAt: number | null }) => x.deletedAt === null
  if (!pages.some(live) && !useTasksStore.getState().tasks.some(live)) return false
  const { last } = await bridge.getBackupInfo()
  if (last !== null && sameDay(last, now)) return false
  const { buildExport } = await import('../account/exportData')
  await bridge.saveBackup(await buildExport(ctx()))
  return true
}

/** Desktop app without an account: the device has the only copy, so keep a few days of it in case the data itself breaks. */
export function useAutoBackup(): void {
  useEffect(() => {
    if (!isLocalMode() || !window.lockin?.saveBackup) return
    const run = () => void backUpOnce().catch((err) => console.error('Automatic backup failed', err))
    const first = setTimeout(run, FIRST_MS)
    const every = setInterval(run, EVERY_MS)
    return () => {
      clearTimeout(first)
      clearInterval(every)
    }
  }, [])
}
