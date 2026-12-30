import { readFileSync } from 'node:fs'
import { writeFileAtomic } from './desktopSettings'

export interface GoogleClient { id: string; secret: string }

/**
 * The Google login client to use. One that is built in is also kept in `file`, for a later version without one: the
 * public download has none, and an update to it must not take Google login away.
 */
export function keepGoogleClient(file: string, builtIn: GoogleClient): GoogleClient {
  let kept: GoogleClient | null = null
  try {
    const v = JSON.parse(readFileSync(file, 'utf8')) as Partial<GoogleClient> | null
    if (typeof v?.id === 'string' && typeof v.secret === 'string') kept = { id: v.id, secret: v.secret }
  } catch { /* none yet, or damaged */ }
  if (!builtIn.id) return kept ?? builtIn
  if (kept?.id !== builtIn.id || kept.secret !== builtIn.secret) {
    try {
      writeFileAtomic(file, JSON.stringify(builtIn))
    } catch (err) {
      console.error('Keeping the Google login settings failed', err)
    }
  }
  return builtIn
}
