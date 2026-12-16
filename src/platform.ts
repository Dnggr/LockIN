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
}

export interface DesktopBridge {
  hostname: string
  googleSignIn(): Promise<{ idToken: string }>
  onBeforeClose(cb: () => Promise<void>): void
  setReminders(items: ScheduleItem[]): void
  testNotification(): void
  onOpenRoute(cb: (route: string) => void): void
  getDesktopSettings(): Promise<DesktopSettings>
  setDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
  onHidden(cb: () => void): void
}

declare global {
  interface Window {
    lockin?: DesktopBridge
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
