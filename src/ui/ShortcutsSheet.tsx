import { useEffect, useRef } from 'react'
import { Keys } from './Keys'
import { SHORTCUTS } from './shortcuts'

export function ShortcutsSheet({ open, onClose, returnTo }: { open: boolean; onClose(): void; returnTo?: Element | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const back = returnTo ?? document.activeElement
    ref.current?.focus()
    return () => {
      if (back instanceof HTMLElement && back.isConnected) back.focus()
    }
  }, [open, returnTo])
  if (!open) return null
  const groups = [...new Set(SHORTCUTS.map((s) => s.group))]
  return (
    <div
      className="fx-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[8vh]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }}
        className="fx-dialog max-h-[80vh] w-full max-w-md overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 shadow-xl outline-none dark:border-neutral-700 dark:bg-neutral-900"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Keyboard shortcuts</h2>
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800">Close</button>
        </div>
        {groups.map((g) => (
          <section key={g} aria-label={g} className="mb-3 last:mb-0">
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500">{g}</h3>
            <ul>
              {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                <li key={s.keys.join('+')} className="flex items-center justify-between py-1 text-sm">
                  <span>{s.label}</span>
                  <span className="flex gap-1">
                    <Keys keys={s.keys} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
