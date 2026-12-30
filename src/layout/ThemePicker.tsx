import { useEffect, useState } from 'react'
import { applyTheme, getTheme, THEME_EVENT, THEMES, type Theme, type ThemeInfo } from './theme'

const [DARK, LIGHT] = THEMES

/** The app in miniature: strip, page, a line of text and a button. */
function Preview({ page, bar, text, accent }: ThemeInfo) {
  return (
    <span className="flex h-full flex-1" style={{ background: page }}>
      <span className="w-1/4" style={{ background: bar }} />
      <span className="flex flex-1 flex-col justify-center gap-1.5 px-2">
        <span className="h-1 w-4/5 rounded-full" style={{ background: text }} />
        <span className="h-2 w-1/2 rounded-sm" style={{ background: accent }} />
      </span>
    </span>
  )
}

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(getTheme)
  useEffect(() => {
    const sync = () => setTheme(getTheme())
    window.addEventListener(THEME_EVENT, sync)
    return () => window.removeEventListener(THEME_EVENT, sync)
  }, [])
  const choices: [Theme, string, ThemeInfo[]][] = [
    ...THEMES.map((t): [Theme, string, ThemeInfo[]] => [t.id, t.label, [t]]),
    ['system', 'System', [LIGHT, DARK]],
  ]
  return (
    <fieldset className="text-sm">
      <legend>Theme</legend>
      <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {choices.map(([id, label, previews]) => (
          <label key={id} className="cursor-pointer text-center">
            <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => applyTheme(id)} className="peer sr-only" />
            <span
              aria-hidden="true"
              className="fx-lift flex h-14 overflow-hidden rounded-lg border border-neutral-300 ring-offset-2 ring-offset-white peer-checked:ring-2 peer-checked:ring-blue-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-blue-500 dark:border-neutral-700 dark:ring-offset-neutral-950 dark:peer-checked:ring-blue-400"
            >
              {previews.map((t) => <Preview key={t.id} {...t} />)}
            </span>
            <span className="mt-1.5 block text-neutral-600 peer-checked:font-medium peer-checked:text-neutral-900 dark:text-neutral-400 dark:peer-checked:text-white">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
