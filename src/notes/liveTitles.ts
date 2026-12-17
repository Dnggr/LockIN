import { create } from 'zustand'

interface LiveTitles { titles: Record<string, string> }

/** Titles typed but not saved yet (saving waits 2 s), so the tree can show them at once. */
export const useLiveTitles = create<LiveTitles>(() => ({ titles: {} }))

export function setLiveTitle(id: string, title: string): void {
  useLiveTitles.setState((s) => ({ titles: { ...s.titles, [id]: title } }))
}

export function dropLiveTitles(ids: string[]): void {
  if (ids.length === 0) return
  useLiveTitles.setState((s) => {
    const titles = { ...s.titles }
    for (const id of ids) delete titles[id]
    return { titles }
  })
}
