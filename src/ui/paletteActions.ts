import { addWater } from '../health/healthRepo'
import { useHealthStore } from '../health/healthStore'
import { useTimerStore } from '../focus/timerStore'
import { todayStr } from '../tasks/dates'
import { toggleTheme } from '../layout/theme'
import { usePrefsStore } from '../settings/prefsStore'
import { showToast } from './toast'
import { unlockSound } from '../focus/sounds'

/** What an action may do. The palette supplies these. */
export interface PaletteContext {
  /** Moves the user somewhere: focus belongs to the destination, not the old opener. */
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
      unlockSound()
      if (!t.timer) t.startPomodoro()
      c.navigate('/focus')
    },
  },
  goTo('go-today', 'Go to Today', '/today'),
  goTo('open-journal', "Open today's journal", '/journal'),
  goTo('go-notes', 'Go to Notes', '/notes'),
  goTo('go-tasks', 'Go to Tasks', '/tasks'),
  goTo('go-calendar', 'Go to Calendar', '/calendar'),
  goTo('go-focus', 'Go to Focus', '/focus'),
  goTo('go-health', 'Go to Health', '/health'),
  goTo('go-motivation', 'Go to Motivation', '/motivation'),
  goTo('go-review', 'Go to Weekly review', '/review'),
  goTo('go-stats', 'Go to Stats', '/stats'),
  goTo('go-templates', 'Go to Templates', '/templates'),
  goTo('go-trash', 'Go to Trash', '/trash'),
  goTo('go-settings', 'Go to Settings', '/settings'),
  { id: 'add-water', label: 'Add a glass of water', run: () => {
      const date = todayStr()
      const health = useHealthStore.getState()
      // The store catches up after the local write; the count shown is what it will be.
      const count = Math.max(0, health.byDate[date]?.water ?? 0) + 1
      addWater(health.ctx(), date, 1)
      showToast(`Water: ${count} / ${usePrefsStore.getState().prefs.waterGoal}`)
    },
  },
  { id: 'toggle-theme', label: 'Toggle theme', run: () => toggleTheme() },
  { id: 'shortcuts', label: 'Show keyboard shortcuts', run: (c) => c.showShortcuts() },
]

export function filterActions(query: string): PaletteAction[] {
  const q = query.trim().toLowerCase()
  return PALETTE_ACTIONS.filter((a) => a.label.toLowerCase().includes(q))
}
