import { getDeviceName } from '../platform'
import { createAutosaver } from './autosaver'
import { savePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { saveVersion } from './versionsRepo'

export const autosaver = createAutosaver({
  save: (id, title, content) => savePage(usePagesStore.getState().ctx(), id, { title, content }),
  onHistory: (id, content) => saveVersion(usePagesStore.getState().ctx(), id, content, getDeviceName()),
})
