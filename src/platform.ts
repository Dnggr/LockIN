import { Capacitor } from '@capacitor/core'

export type Platform = 'electron' | 'android' | 'web'

/** Mirrors ScheduleItem in electron/reminderSchedule.ts. */
export interface ScheduleItem {
  id: string
  at: number
  title: string
  body: string
  route: string
}

/** Mirrors DesktopSettings in electron/desktopSettings.ts. */
export interface DesktopSettings {
  keepInTray: boolean
  openAtLogin: boolean
  /** The quick-capture shortcut is switched on. */
  quickCapture: boolean
  /** The OS accepted the shortcut (read-only; false when it is taken or unsupported). */
  registered: boolean
}

/** Mirrors BackupInfo in electron/backups.ts. */
export interface BackupInfo {
  dir: string
  last: number | null
  count: number
}

/** Mirrors CaptureResult in electron/captureLogic.ts. */
export type CaptureResult = { ok: true; where: 'note' | 'task'; label: string } | { ok: false; message: string }

/** The quick-capture window's bridge (electron/capturePreload.ts). */
export interface CaptureBridge {
  submit(text: string): Promise<CaptureResult>
  hide(): void
  onShow(cb: () => void): void
}

/** How an update ended. `manual`: this installation cannot update itself. `permission`: Android has to allow it first. */
export type UpdateResult = { kind: 'started' | 'manual' | 'permission' | 'cancelled' } | { kind: 'failed'; message: string }

export interface DesktopBridge {
  hostname: string
  /** Colors of the window's own buttons, as #rrggbb. */
  setTitleBar(color: string, symbolColor: string): void
  googleSignIn(): Promise<{ idToken: string }>
  onBeforeClose(cb: () => Promise<void>): void
  setReminders(items: ScheduleItem[]): void
  testNotification(): void
  onOpenRoute(cb: (route: string) => void): void
  getDesktopSettings(): Promise<DesktopSettings>
  setDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
  onHidden(cb: () => void): void
  /** Downloads, checks and installs that version; when it starts installing, LockIN closes and opens again. */
  installUpdate(version: string): Promise<UpdateResult>
  onUpdateProgress(cb: (percent: number) => void): void
  /** Daily copies of the data on this computer (no account). */
  getBackupInfo(): Promise<BackupInfo>
  saveBackup(zip: Uint8Array): Promise<BackupInfo>
  deleteBackups(): Promise<void>
  openBackups(): void
  /** Register while signed in, clear (null) on logout. */
  onCapture(cb: ((text: string) => Promise<CaptureResult>) | null): void
}

declare global {
  interface Window {
    lockin?: DesktopBridge
    capture?: CaptureBridge
  }
}

export function getPlatform(): Platform {
  if (typeof window !== 'undefined' && window.lockin) return 'electron'
  if (Capacitor.getPlatform() === 'android') return 'android'
  return 'web'
}

const DEVICE_KEY = 'lockin.deviceName'

export function getDeviceName(): string {
  const saved = localStorage.getItem(DEVICE_KEY)
  if (saved) return saved
  const p = getPlatform()
  if (p === 'electron') return window.lockin?.hostname || 'Desktop'
  return p === 'android' ? 'Android phone' : 'Browser'
}

export function setDeviceName(name: string): void {
  localStorage.setItem(DEVICE_KEY, name)
}
