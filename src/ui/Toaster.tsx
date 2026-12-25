import { dismissToast, pauseToast, resumeToast, useToastStore } from './toast'

/** Mounted once in AppShell. The status region stays in the DOM so screen readers announce changes. */
export function Toaster() {
  const { message, seq, action } = useToastStore()
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bar-h)+1.5rem)] z-50 flex justify-center px-4 md:bottom-6">
      {message && (
        <span
          key={seq}
          onPointerEnter={action ? pauseToast : undefined}
          onPointerLeave={action ? resumeToast : undefined}
          onFocus={action ? pauseToast : undefined}
          onBlur={action ? resumeToast : undefined}
          className={`fx-toast ${action ? 'pointer-events-auto' : ''} flex items-center gap-3 rounded-full bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900`}
        >
          {message}
          {action && (
            <button
              type="button"
              onClick={() => { dismissToast(); action.run() }}
              className="-my-1 -mr-2 rounded-full px-2 py-1 font-semibold underline underline-offset-2 hover:bg-white/15 dark:hover:bg-black/10"
            >
              {action.label}
            </button>
          )}
        </span>
      )}
    </div>
  )
}
