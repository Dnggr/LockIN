import { useEffect, useRef, type ReactNode } from 'react'

export const btn = 'rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800'
export const main = 'rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'
export const field = 'rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900'

export function Dialog({ label, onClose, children }: { label: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const back = document.activeElement
    const own = ref.current?.querySelector<HTMLElement>('[data-autofocus]')
    ;(own ?? ref.current)?.focus()
    return () => { if (back instanceof HTMLElement && back.isConnected) back.focus() }
  }, [])
  return (
    <div className="fx-backdrop fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-3 py-[6vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }}
        className="fx-dialog w-full max-w-xl rounded-lg border border-neutral-200 bg-white p-5 shadow-xl outline-none dark:border-neutral-700 dark:bg-neutral-900"
      >
        <h2 className="mb-3 text-lg font-semibold">{label}</h2>
        {children}
      </div>
    </div>
  )
}
