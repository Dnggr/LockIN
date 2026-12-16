import { addWater } from '../health/healthRepo'
import { useHealthStore } from '../health/healthStore'
import { useTimerStore } from '../focus/timerStore'
import { todayStr } from '../tasks/dates'
import { toggleTheme } from '../layout/theme'

/** What an action may do. The palette supplies these. */
export interface PaletteContext {
  navigate(path: string, state?: unknown): void
  newNote(): void
  showShortcuts(): void
}

export interface PaletteAction {
  id: string
  label: string
  run(c: PaletteContext): void
}

const goTo = (id: string, label: string, path: string): PaletteAction => ({ id, label, run: (c) => c.navigate(path) })

/** One list; later features add an entry each (Go to Stats, Open today's journal). */
export const PALETTE_ACTIONS: readonly PaletteAction[] = [
  { id: 'new-note', label: 'New note', run: (c) => c.newNote() },
  { id: 'new-task', label: 'New task', run: (c) => c.navigate('/tasks', { focusAdd: true }) },
  {
    id: 'start-focus',
    label: 'Start focus',
    run: (c) => {
      const t = useTimerStore.getState()
      if (!t.timer) t.startPomodoro()
      c.navigate('/focus')
    },
  },
  goTo('go-today', 'Go to Today', '/today'),
  goTo('go-tasks', 'Go to Tasks', '/tasks'),
  goTo('go-calendar', 'Go to Calendar', '/calendar'),
  goTo('go-focus', 'Go to Focus', '/focus'),
  goTo('go-health', 'Go to Health', '/health'),
  goTo('go-settings', 'Go to Settings', '/settings'),
  { id: 'add-water', label: 'Add a glass of water', run: () => addWater(useHealthStore.getState().ctx(), todayStr(), 1) },
  { id: 'toggle-theme', label: 'Toggle theme', run: () => toggleTheme() },
  { id: 'shortcuts', label: 'Show keyboard shortcuts', run: (c) => c.showShortcuts() },
]

export function filterActions(query: string): PaletteAction[] {
  const q = query.trim().toLowerCase()
  return PALETTE_ACTIONS.filter((a) => a.label.toLowerCase().includes(q))
}
