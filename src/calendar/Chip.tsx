import { inLane, itemLabel, minLabel, type Item } from './items'

/** A ring for a task, filled in with a tick once done. */
function TaskMark({ item, color }: { item: Item; color: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="mr-1 inline-block h-3 w-3 shrink-0 align-[-2px]" fill="none" stroke={color} strokeWidth="1.5">
      <circle cx="6" cy="6" r="5" />
      {item.done && <path d="M3.5 6.2 5.3 8l3.2-3.8" />}
    </svg>
  )
}

interface Props { item: Item; onOpen(item: Item): void; held?: boolean; first?: boolean; last?: boolean }

/** One line in the month and in the row above the hours: a bar for a whole day, else a dot, the time and the title. */
export function Chip({ item, onOpen, held = false, first = true, last = true }: Props) {
  const bar = item.kind === 'event' && inLane(item)
  const time = item.min ?? item.hint
  const label = itemLabel(item)
  return (
    <button
      type="button"
      data-key={item.key}
      aria-label={label}
      title={label}
      // On its later days it is the same thing again: one stop for the keyboard and the screen reader.
      aria-hidden={first ? undefined : true}
      tabIndex={first ? undefined : -1}
      onClick={() => onOpen(item)}
      style={bar ? { backgroundColor: item.color, color: '#fff' } : undefined}
      className={`block h-5 w-full touch-manipulation select-none truncate px-1.5 text-left text-xs leading-5 ${bar ? '' : 'text-neutral-900 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800'} ${
        first ? 'rounded-l' : ''} ${last ? 'rounded-r' : ''} ${item.done ? 'line-through opacity-60' : ''} ${held ? 'opacity-40' : ''}`}
    >
      {bar ? (first ? item.title : '\u00a0') : (
        <>
          {item.kind === 'event' && <span aria-hidden="true" className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />}
          {item.kind === 'task' && <TaskMark item={item} color="currentColor" />}
          {item.kind === 'deadline' && <span className="text-amber-700 dark:text-amber-400">⚑ </span>}
          {time !== null && <span className="mr-1 hidden text-neutral-600 sm:inline dark:text-neutral-400">{minLabel(time)}</span>}
          {item.title}
        </>
      )}
    </button>
  )
}

/** A block on the hour grid. `box` is where it goes, in pixels and parts of the column. */
export function Block({ item, box, onOpen, held = false, ghost = false, tail = true }: Props & {
  box: { top: number; height: number; left: number; width: number }
  /** Follows the pointer: it only shows where the thing will be. */
  ghost?: boolean
  /** Its end is on this day, so it can be pulled. */
  tail?: boolean
}) {
  const label = itemLabel(item)
  const tall = box.height >= 34
  const time = item.min === null ? '' : minLabel(item.min)
  const style = {
    top: box.top, height: Math.max(box.height - 1, 18), left: `calc(${box.left * 100}% + 1px)`, width: `calc(${box.width * 100}% - 3px)`, backgroundColor: item.color, color: '#fff',
  }
  const text = (
    <>
      <span className={`${tall ? 'line-clamp-2' : 'truncate'} block font-medium ${item.done ? 'line-through' : ''}`}>
        {item.kind === 'task' && <TaskMark item={item} color="currentColor" />}
        {item.title}{!tall && time && <span className="font-normal">, {time}</span>}
      </span>
      {tall && <span className="block truncate">{time}{item.event?.place ? `, ${item.event.place}` : ''}</span>}
    </>
  )
  const cls = 'absolute flex flex-col justify-start overflow-hidden rounded px-1.5 text-left text-xs leading-4 ring-1 ring-white dark:ring-neutral-950'
  if (ghost) return <div data-testid="ghost" style={style} className={`${cls} fx-held pointer-events-none z-10 shadow-lg`}>{text}</div>
  return (
    <button type="button" data-key={item.key} aria-label={label} title={label} onClick={() => onOpen(item)} style={style} className={`${cls} fx-lift touch-manipulation select-none ${held ? 'opacity-40' : item.done ? 'opacity-70' : ''}`}>
      {text}
      {tail && <span data-resize="" aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />}
    </button>
  )
}
