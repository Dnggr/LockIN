import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { useNewRootPage } from '../notes/PageTree'
import { usePagesStore } from '../notes/pagesStore'
import { getPlatform } from '../platform'
import { showToast } from '../ui/toast'

/** Shared from another app. `pictures` are paths of copies on the phone; `failed` counts those that could not be copied. */
export interface Shared { kind: 'shared'; title: string; text: string; pictures: string[]; failed: number }
type Item = Shared | { kind: 'note' } | { kind: 'task' }

const Incoming = registerPlugin<{
  take(): Promise<{ items: Item[] }>
  addListener(event: 'incoming', cb: () => void): Promise<PluginListenerHandle>
}>('Incoming')

/** Android only: turns what other apps share into notes, and answers the shortcuts of the icon. See IncomingPlugin.java. */
export function useIncoming(): void {
  const navigate = useNavigate()
  const newNote = useNewRootPage()
  // A new note goes after the last one, so the list has to be there. Until then the phone's side keeps it.
  const ready = usePagesStore((s) => s.loaded && s.uid !== null)
  const live = useRef({ navigate, newNote })
  live.current = { navigate, newNote }
  useEffect(() => {
    if (!ready || getPlatform() !== 'android') return
    let stopped = false
    const failed = (err: unknown) => {
      console.error('Adding what was shared failed', err)
      showToast('Could not add what was shared')
    }
    const open = async (item: Item) => {
      if (item.kind === 'note') live.current.newNote()
      else if (item.kind === 'task') live.current.navigate('/tasks/new')
      else {
        const { addShared } = await import('./addShared')
        live.current.navigate(`/page/${await addShared(item)}`)
      }
    }
    const takeAll = async () => {
      const { items } = await Incoming.take()
      // Each on its own: one that fails must not lose the others.
      for (const item of items) await open(item).catch(failed)
    }
    const run = () => void takeAll().catch(failed)
    const listening = Incoming.addListener('incoming', run)
    void listening.then(() => { if (!stopped) run() })
    return () => {
      stopped = true
      void listening.then((l) => l.remove())
    }
  }, [ready])
}
