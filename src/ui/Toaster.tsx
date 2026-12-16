import { useToastStore } from './toast'

/** Mounted once in AppShell. The status region stays in the DOM so screen readers announce changes. */
export function Toaster() {
  const { message, seq } = useToastStore()
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6">
      {message && (
        <span key={seq} className="fx-toast rounded-full bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900">
          {message}
        </span>
      )}
    </div>
  )
}
