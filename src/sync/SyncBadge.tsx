import { useSyncExternalStore } from 'react'
import { authHealth } from '../auth/authHealth'
import type { SyncStatus, SyncTracker } from './syncTracker'

/** While auth is failing nothing reaches the server, so never claim Synced. */
export function effectiveStatus(status: SyncStatus, authFailing: boolean): SyncStatus {
  return authFailing ? { kind: 'offline' } : status
}

export function useSyncStatus(tracker: SyncTracker): SyncStatus {
  const status = useSyncExternalStore(
    (cb) => tracker.subscribe(cb),
    () => tracker.getStatus(),
  )
  const authFailing = useSyncExternalStore(authHealth.subscribe, authHealth.isFailing)
  return effectiveStatus(status, authFailing)
}

const LABELS = {
  synced: 'Synced',
  saving: 'Saving',
  offline: 'Offline, changes saved on this device',
  local: 'Saved on this device',
  error: 'Sync error',
} as const

const DOTS = {
  synced: 'bg-green-500',
  saving: 'bg-amber-400',
  offline: 'bg-zinc-400',
  local: 'bg-green-500',
  error: 'bg-red-500',
} as const

/** `compact`: a dot, with the words as its tooltip and for screen readers. The notice above the page has Retry then. */
export function SyncBadge({ status, onRetry, compact = false }: { status: SyncStatus; onRetry: () => void; compact?: boolean }) {
  const isError = status.kind === 'error'
  return (
    <div
      role="status"
      title={isError ? status.message : compact ? LABELS[status.kind] : undefined}
      className={`flex items-center gap-2 text-xs ${isError ? 'text-red-500' : 'text-neutral-500 dark:text-neutral-400'}`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${DOTS[status.kind]}`} />
      <span className={compact ? 'sr-only' : undefined}>{LABELS[status.kind]}</span>
      {isError && !compact && (
        <button type="button" onClick={onRetry} className="rounded border border-red-500 px-1.5 py-0.5">
          Retry
        </button>
      )}
    </div>
  )
}
