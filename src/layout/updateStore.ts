import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { create } from 'zustand'
import { getPlatform, type UpdateResult } from '../platform'
import { flushAll } from '../sync/flushRegistry'
import { APP_VERSION, isNewer, latestVersion } from './updates'

export type UpdateState =
  | { kind: 'idle' | 'checking' | 'current' | 'offline' }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'started' | 'manual' | 'permission' | 'cancelled'; version: string }
  | { kind: 'failed'; version: string; message: string }

/** See UpdaterPlugin.java. */
const Updater = registerPlugin<{
  install(options: { version: string }): Promise<UpdateResult>
  addListener(event: 'progress', cb: (e: { percent: number }) => void): Promise<PluginListenerHandle>
}>('Updater')

export const useUpdateStore = create<{ state: UpdateState }>(() => ({ state: { kind: 'idle' } }))
const set = (state: UpdateState) => useUpdateStore.setState({ state })

/** Android goes on in its own dialog, which can be refused: the button works again then. */
export const isBusy = (s: UpdateState): boolean =>
  s.kind === 'checking' || s.kind === 'downloading' || (s.kind === 'started' && getPlatform() !== 'android')

export const dismissUpdate = (): void => { if (!isBusy(useUpdateStore.getState().state)) set({ kind: 'idle' }) }

async function install(version: string): Promise<UpdateResult> {
  const progress = (percent: number) => {
    if (useUpdateStore.getState().state.kind === 'downloading') set({ kind: 'downloading', version, percent })
  }
  if (getPlatform() === 'electron') {
    window.lockin!.onUpdateProgress(progress)
    return window.lockin!.installUpdate(version)
  }
  if (getPlatform() !== 'android') return { kind: 'manual' }
  const listening = await Updater.addListener('progress', (e) => progress(e.percent))
  try {
    return await Updater.install({ version })
  } finally {
    void listening.remove()
  }
}

/** The Update button: looks for a newer version, and downloads and installs it. LockIN asks nobody before it is pressed. */
export async function startUpdate(): Promise<void> {
  if (isBusy(useUpdateStore.getState().state)) return
  set({ kind: 'checking' })
  let version: string
  try {
    version = await latestVersion()
  } catch (err) {
    console.error('Update check failed', err)
    return set({ kind: 'offline' })
  }
  if (!isNewer(version, APP_VERSION)) return set({ kind: 'current' })
  set({ kind: 'downloading', version, percent: 0 })
  // Typed text is saved now; closing the window saves again.
  flushAll()
  try {
    set({ ...(await install(version)), version })
  } catch (err) {
    console.error('Update failed', err)
    set({ kind: 'failed', version, message: 'The update did not work.' })
  }
}
