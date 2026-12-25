import { useEffect, useState } from 'react'
import { YourData } from '../account/YourData'
import { signOutAndClear } from '../auth/authService'
import { LogoutDialog } from '../auth/LogoutDialog'
import { isLocalMode } from '../firebase/mode'
import { LocalAccount } from '../local/LocalAccount'
import { getDeviceName, getPlatform, setDeviceName } from '../platform'
import type { Prefs } from '../settings/prefsRepo'
import { usePrefsStore } from '../settings/prefsStore'
import { syncTracker } from '../sync/index'
import { useTasksStore } from '../tasks/tasksStore'
import { estimateRatio, learningMessage } from '../tasks/taskModel'
import { templateExists } from '../journal/journal'
import { BUILTIN_NOTE_TEMPLATES } from '../templates/noteTemplates'
import { useTemplatesStore } from '../templates/templatesStore'
import { About } from './About'
import { AndroidReminderTest } from './AndroidReminderTest'
import { DesktopSettings } from './DesktopSettings'
import { getMotion, setMotion, type Motion } from '../ui/motion'
import { applyTheme, getTheme, THEME_EVENT, type Theme } from './theme'

const field =
  'mt-1 block w-full rounded border border-neutral-300 bg-white px-3 py-2 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100'

export function SettingsView() {
  const [theme, setTheme] = useState<Theme>(getTheme)
  useEffect(() => {
    const sync = () => setTheme(getTheme())
    window.addEventListener(THEME_EVENT, sync)
    return () => window.removeEventListener(THEME_EVENT, sync)
  }, [])
  const [motion, setMotionState] = useState<Motion>(getMotion)
  const [device, setDevice] = useState(getDeviceName)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const prefs = usePrefsStore((s) => s.prefs)
  const setPrefs = usePrefsStore((s) => s.setPrefs)
  const templates = useTemplatesStore((s) => s.templates)
  const templatesLoaded = useTemplatesStore((s) => s.loaded)
  const ownTemplates = templates.filter((t) => !t.deletedAt)
  // A deleted template falls back to blank. Until templates load, show the stored value as is.
  const journalValue = !templatesLoaded || templateExists(prefs.journalTemplate, templates) ? prefs.journalTemplate : 'blank'
  const learning = learningMessage(useTasksStore((s) => estimateRatio(s.tasks)))

  const onTheme = (t: Theme) => {
    setTheme(t)
    applyTheme(t)
  }

  const onMotion = (m: Motion) => {
    setMotionState(m)
    setMotion(m)
  }

  const onDeviceBlur = () => {
    const name = device.trim()
    if (name) setDeviceName(name)
    setDevice(getDeviceName())
  }

  const logOut = () => {
    if (syncTracker.hasUnsynced()) setConfirmLogout(true)
    else void signOutAndClear()
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <h1 className="text-2xl font-bold">Settings</h1>
      <label className="block text-sm">
        Theme
        <select className={field} value={theme} onChange={(e) => onTheme(e.target.value as Theme)}>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
          <option value="system">System</option>
        </select>
      </label>
      <label className="block text-sm">
        Animations
        <select className={field} value={motion} onChange={(e) => onMotion(e.target.value as Motion)}>
          <option value="on">On</option>
          <option value="reduced">Reduced</option>
          <option value="off">Off</option>
        </select>
      </label>
      <label className="block text-sm">
        Time limit
        <select
          className={field}
          value={prefs.parkinsonPct}
          onChange={(e) => setPrefs({ parkinsonPct: Number(e.target.value) as Prefs['parkinsonPct'] })}
        >
          <option value={50}>50% of estimate</option>
          <option value={75}>75% of estimate</option>
          <option value={100}>100% of estimate</option>
        </select>
      </label>
      <div className="-mt-4 space-y-1 text-xs text-neutral-500">
        <p>A task's time limit starts at this share of its estimate, and its focus timer counts down the limit.</p>
        {learning && <p>{learning}</p>}
      </div>
      <label className="block text-sm">
        Week starts on
        <select
          className={field}
          value={prefs.weekStart}
          onChange={(e) => setPrefs({ weekStart: Number(e.target.value) as Prefs['weekStart'] })}
        >
          <option value={1}>Monday</option>
          <option value={0}>Sunday</option>
        </select>
      </label>
      <label className="block text-sm">
        Journal template
        <select className={field} value={journalValue} onChange={(e) => setPrefs({ journalTemplate: e.target.value })}>
          <option value="blank">Blank</option>
          {BUILTIN_NOTE_TEMPLATES.map((t) => <option key={`builtin:${t.name}`} value={`builtin:${t.name}`}>{t.name}</option>)}
          {ownTemplates.map((t) => <option key={t.id} value={t.id!}>{t.name}</option>)}
        </select>
      </label>
      <label className="block text-sm">
        Device name
        <input className={field} value={device} onChange={(e) => setDevice(e.target.value)} onBlur={onDeviceBlur} />
        <span className="mt-1 block text-xs text-neutral-500">Shown on the history copies saved from this device.</span>
      </label>
      {getPlatform() === 'electron' && <DesktopSettings />}
      {getPlatform() === 'android' && <AndroidReminderTest />}
      {getPlatform() === 'electron' && (
        <button
          type="button"
          onClick={() => window.lockin?.testNotification()}
          className="block rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
        >
          Test reminder
        </button>
      )}
      {isLocalMode() ? (
        <LocalAccount />
      ) : (
        <button
          type="button"
          onClick={logOut}
          className="rounded border border-red-500 px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
        >
          Log out
        </button>
      )}
      {confirmLogout && <LogoutDialog onCancel={() => setConfirmLogout(false)} onDiscard={() => void signOutAndClear()} />}
      <YourData />
      <About />
    </div>
  )
}
