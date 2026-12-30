import { create } from 'zustand'

const KEY = 'lockin.notesPanel'

/** Whether this device hides the notes list beside the icon strip. */
export const useNotesPanel = create<{ hidden: boolean; setHidden(hidden: boolean): void }>((set) => ({
  hidden: localStorage.getItem(KEY) === 'hidden',
  setHidden: (hidden) => {
    localStorage.setItem(KEY, hidden ? 'hidden' : 'shown')
    set({ hidden })
  },
}))

const NOTE_PATH = /^\/(notes|page|journal)(\/|$)/
export const isNotePath = (pathname: string): boolean => NOTE_PATH.test(pathname)

/** Only beside notes. On /notes itself always: without the list that page would be empty. */
export const panelShown = (pathname: string, hidden: boolean): boolean =>
  isNotePath(pathname) && (!hidden || pathname === '/notes')
