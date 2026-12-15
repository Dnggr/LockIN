export type SyncStatus =
  | { kind: 'synced' }
  | { kind: 'saving' }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }

export interface SyncTracker {
  run(op: () => Promise<unknown>): void
  notifyPending(): void
  retry(): void
  hasUnsynced(): boolean
  getStatus(): SyncStatus
  subscribe(cb: (s: SyncStatus) => void): () => void
}

export interface SyncTrackerDeps {
  waitForPendingWrites: () => Promise<void>
  isOnline: () => boolean
  onOnlineChange: (cb: () => void) => () => void
}

const SYNCED: SyncStatus = { kind: 'synced' }
const SAVING: SyncStatus = { kind: 'saving' }
const OFFLINE: SyncStatus = { kind: 'offline' }

export function createSyncTracker(deps: SyncTrackerDeps): SyncTracker {
  let generation = 0
  let pending = false
  let failed: Array<() => Promise<unknown>> = []
  let lastError = ''
  let status: SyncStatus = SYNCED
  const subs = new Set<(s: SyncStatus) => void>()

  function compute(): SyncStatus {
    if (failed.length > 0) return { kind: 'error', message: lastError }
    if (pending) return deps.isOnline() ? SAVING : OFFLINE
    return SYNCED
  }

  function update() {
    const next = compute()
    const same = next.kind === status.kind && (next.kind !== 'error' || (status.kind === 'error' && status.message === next.message))
    if (same) return
    status = next
    subs.forEach((cb) => cb(status))
  }

  function notifyPending() {
    const gen = ++generation
    pending = true
    deps.waitForPendingWrites().then(
      () => {
        if (gen === generation) {
          pending = false
          update()
        }
      },
      () => {}, // stay pending: the write has not been confirmed
    )
    update()
  }

  function execute(op: () => Promise<unknown>) {
    const fail = (err: unknown) => {
      lastError = (err instanceof Error && err.message) || 'Upload was rejected'
      if (!failed.includes(op)) failed.push(op)
      update()
    }
    try {
      op().catch(fail)
    } catch (err) {
      fail(err)
    }
  }

  deps.onOnlineChange(update)

  return {
    run(op) {
      execute(op) // start the write first so the wait below covers it
      notifyPending()
    },
    notifyPending,
    retry() {
      const ops = failed
      if (ops.length === 0) return
      failed = []
      ops.forEach(execute)
      notifyPending()
    },
    hasUnsynced: () => pending || failed.length > 0,
    getStatus: () => status,
    subscribe(cb) {
      subs.add(cb)
      return () => { subs.delete(cb) }
    },
  }
}
