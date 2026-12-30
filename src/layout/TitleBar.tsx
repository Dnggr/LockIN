/** Desktop app only: the window is dragged by this bar, and the system draws its buttons on the right end. */
export function TitleBar() {
  if (!window.lockin?.setTitleBar) return null
  return (
    <div className="title-bar fixed inset-x-0 top-0 flex items-center gap-2 border-b border-neutral-200 bg-neutral-100 px-4 text-xs text-neutral-600 select-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
      <img src="favicon-small.png" alt="" className="h-4 w-4" />
      LockIN
    </div>
  )
}
