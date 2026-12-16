import { useState } from 'react'

const btn = 'rounded border border-neutral-300 px-2 py-0.5 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

/** Inline delete confirm (R5): trash icon, then `Delete?` with Delete / Cancel. */
export function ConfirmDelete({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" aria-label={label} onClick={() => setAsking(true)} className="text-sm text-neutral-500 hover:text-red-600">
        ×
      </button>
    )
  }
  return (
    <span className="flex items-center gap-2 text-sm">
      <span>Delete?</span>
      <button type="button" onClick={() => { setAsking(false); onConfirm() }} className={`${btn} text-red-600`}>Delete</button>
      <button type="button" onClick={() => setAsking(false)} className={btn}>Cancel</button>
    </span>
  )
}
