/** Key caps, shared by the shortcuts sheet and the palette rows. Hidden from assistive tech in the palette's option names. */
export function Keys({ keys }: { keys?: readonly string[] }) {
  if (!keys) return null
  return (
    <span aria-hidden="true" className="flex shrink-0 gap-1">
      {keys.map((k, i) => (
        <kbd key={i} className="min-w-6 rounded border border-neutral-300 bg-neutral-100 px-1.5 py-0.5 text-center text-xs dark:border-neutral-600 dark:bg-neutral-800">{k}</kbd>
      ))}
    </span>
  )
}
