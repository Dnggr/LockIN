import { useSyncExternalStore } from 'react'
import type { SyncStatus, SyncTracker } from './syncTracker'

export function useSyncStatus(tracker: SyncTracker): SyncStatus {
  return useSyncExternalStore(
    (cb) => tracker.subscribe(cb),
    () => tracker.getStatus(),
  )
}

const LABELS = {
  synced: 'Synced',
  saving: 'Saving',
  offline: 'Offline, changes saved on this device',
  error: 'Sync error',
} as const

const DOTS = {
  synced: 'bg-green-500',
  saving: 'bg-amber-400',
  offline: 'bg-zinc-400',
  error: 'bg-red-500',
} as const

export function SyncBadge({ status, onRetry }: { status: SyncStatus; onRetry: () => void }) {
  const isError = status.kind === 'error'
  return (
    <div
      role="status"
      title={isError ? status.message : undefined}
      className={`flex items-center gap-2 text-xs ${isError ? 'text-red-500' : 'text-zinc-400'}`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${DOTS[status.kind]}`} />
      <span>{LABELS[status.kind]}</span>
      {isError && (
        <button type="button" onClick={onRetry} className="rounded border border-red-500 px-1.5 py-0.5">
          Retry
        </button>
      )}
    </div>
  )
}
