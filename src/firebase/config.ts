/** The four values of a Firebase web app config that LockIN uses. None of them is a secret. */
export interface CloudConfig { apiKey: string; authDomain: string; projectId: string; appId: string }

export const CONFIG_KEY = 'lockin.firebaseConfig'
const FIELDS = ['apiKey', 'authDomain', 'projectId', 'appId'] as const

function complete(v: Partial<Record<keyof CloudConfig, unknown>> | null): CloudConfig | null {
  if (!v || typeof v !== 'object') return null
  const out = {} as CloudConfig
  for (const f of FIELDS) {
    const value = v[f]
    if (typeof value !== 'string' || !value.trim()) return null
    out[f] = value.trim()
  }
  return out
}

/** Compiled in from `.env.local`. Null in the public download, which belongs to no project. */
export function builtInConfig(): CloudConfig | null {
  return complete({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  })
}

/** Entered on this device. It wins over the built-in one. */
export function ownConfig(): CloudConfig | null {
  try {
    return complete(JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null'))
  } catch {
    return null
  }
}

export const cloudConfig = (): CloudConfig | null => ownConfig() ?? builtInConfig()

/** Takes effect after a reload. Null goes back to the built-in project, if there is one. */
export function saveOwnConfig(config: CloudConfig | null): void {
  if (config) localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
  else localStorage.removeItem(CONFIG_KEY)
}

/**
 * Reads the snippet the Firebase console shows (`const firebaseConfig = { apiKey: "…", … }`), JSON, or
 * `.env` lines. The text is only searched for the four values, never run.
 */
export function parseFirebaseConfig(text: string): CloudConfig | null {
  const env = { apiKey: 'API_KEY', authDomain: 'AUTH_DOMAIN', projectId: 'PROJECT_ID', appId: 'APP_ID' }
  const found: Partial<CloudConfig> = {}
  for (const f of FIELDS) {
    const m =
      new RegExp(`(?:^|[\\s{,"'])${f}["']?\\s*:\\s*["'\`]([^"'\`\\s]+)["'\`]`).exec(text) ??
      new RegExp(`VITE_FIREBASE_${env[f]}\\s*=\\s*["']?([^"'\\s]+)`).exec(text)
    if (m) found[f] = m[1]
  }
  return complete(found)
}
