import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { getPlatform } from '../platform'

const today = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Divisible by 3, so each chunk's base64 is unpadded and the pieces concatenate cleanly. */
const CHUNK = 32766

function toBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK))))
  }
  return parts.join('')
}

/** Message the Capacitor share plugin rejects with when the user closes the share sheet (SharePlugin.java). */
const SHARE_CANCELLED = 'Share canceled'

function download(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * Hands a file to the user. On Android a blob download does nothing in the WebView,
 * so the file is written to the app cache and the system share sheet is opened instead.
 * False when the user closed the share sheet: nothing was saved.
 */
export async function saveFile(bytes: Uint8Array, name: string, type: string, title: string): Promise<boolean> {
  if (getPlatform() !== 'android') {
    download(bytes, name, type)
    return true
  }
  // Cache file is left in place after sharing: the receiving app may still be reading it.
  // The same-day name is overwritten on the next export.
  const { uri } = await Filesystem.writeFile({
    path: name,
    directory: Directory.Cache,
    data: toBase64(bytes),
  })
  try {
    await Share.share({
      files: [uri],
      title,
      dialogTitle: 'Save your export',
    })
  } catch (err) {
    // Closing the share sheet rejects; that is the user's choice, not a failure.
    if (err instanceof Error && err.message === SHARE_CANCELLED) return false
    throw err
  }
  return true
}

export const saveExport = (bytes: Uint8Array): Promise<boolean> =>
  saveFile(bytes, `lockin-export-${today()}.zip`, 'application/zip', 'LockIN export')
