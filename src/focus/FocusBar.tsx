import { useNavigate } from 'react-router'
import { useTasksStore } from '../tasks/tasksStore'
import { isUp, remainingMs } from './timerModel'
import { useTimerStore } from './timerStore'
import { MuteButton } from './SoundControls'
import { unlockSound } from './sounds'

/** `mm:ss`, or `h:mm:ss` from one hour. Never below 0:00. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`
}

/** The running timer and the current time (refreshed every second by the store). */
export function useTimer() {
  const timer = useTimerStore((s) => s.timer)
  // The store's `now` lags up to a second behind actions; never show time from before them.
  const now = Math.max(useTimerStore((s) => s.now), timer?.runningSince ?? 0)
  return { timer, now }
}

const button =
  'rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50 disabled:hover:bg-transparent dark:border-neutral-700 dark:hover:bg-neutral-800'

/** Above the routed view while a timer exists: countdown, controls, and the "Time's up." prompt. */
export function FocusBar() {
  const navigate = useNavigate()
  const { timer, now } = useTimer()
  // Marking done needs the task from the store: before it loads, Done would silently skip it.
  const loaded = useTasksStore((s) => s.loaded)
  if (!timer) return null
  const store = useTimerStore.getState()
  const isTask = timer.kind === 'task'
  const up = isTask && isUp(timer, now)
  const paused = timer.runningSince === null

  const split = () => {
    const r = store.finish('split')
    if (!r) return
    const { deadline, title } = r.splitFrom
    const title2 = `title=${encodeURIComponent(`${title} (part 2)`)}`
    navigate(`/tasks/new?${deadline ? `deadline=${deadline}&` : ''}${title2}`)
  }

  return (
    <section
      aria-label="Focus timer"
      className="flex flex-wrap items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm dark:border-neutral-800 dark:bg-neutral-900"
    >
      <span className="min-w-24 flex-1 truncate font-medium">{timer.title}</span>
      <MuteButton />
      {up ? (
        <>
          <span role="status" className="font-semibold text-red-600 dark:text-red-400">Time's up.</span>
          <button type="button" className={button} disabled={!loaded} onClick={() => store.finish('done')}>Done</button>
          {!timer.extended && <button type="button" className={button} onClick={store.extend}>+10 min</button>}
          <button type="button" className={button} disabled={!loaded} onClick={split}>Split the task</button>
          <button type="button" className={button} onClick={() => store.finish('stop')}>Stop</button>
        </>
      ) : (
        <>
          <span className="font-mono tabular-nums">{formatClock(remainingMs(timer, now))}</span>
          {paused ? (
            <button type="button" className={button} onClick={() => { unlockSound(); store.resume() }}>Resume</button>
          ) : (
            <button type="button" className={button} onClick={store.pause}>Pause</button>
          )}
          {!timer.extended && <button type="button" className={button} onClick={store.extend}>+10 min</button>}
          {isTask && <button type="button" className={button} disabled={!loaded} onClick={() => store.finish('done')}>Finish early</button>}
          <button type="button" className={button} onClick={() => store.finish('stop')}>Stop</button>
        </>
      )}
    </section>
  )
}
