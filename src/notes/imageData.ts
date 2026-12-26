/** A picture as stored: small enough for one database record, so it syncs like everything else. */
export interface ImageData { data: string; type: string; width: number; height: number }

export const IMAGE_TYPES: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' }
/** Characters of the data URL. A record holds at most 1 MiB. */
export const MAX_IMAGE_CHARS = 700_000
const DATA_URL = /^data:(image\/(?:webp|jpeg|png|gif));base64,([A-Za-z0-9+/=]+)$/

/** Only what `<img>` shows as a plain picture: a stored value is never trusted to be one. */
export const isImageData = (data: unknown): data is string => typeof data === 'string' && DATA_URL.test(data)

export function toBytes(data: string): Uint8Array {
  const raw = atob(DATA_URL.exec(data)?.[2] ?? '')
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export function toDataUrl(bytes: Uint8Array, type: string): string {
  let raw = ''
  // In parts: one call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${type};base64,${btoa(raw)}`
}

/** Ids of the pictures in stored note content. */
export function imageIds(content: unknown): string[] {
  if (typeof content !== 'string' || !content.includes('"noteImage"')) return []
  const ids: string[] = []
  const walk = (n: { type?: string; attrs?: { imageId?: unknown }; content?: unknown } | null) => {
    if (n?.type === 'noteImage' && typeof n.attrs?.imageId === 'string') ids.push(n.attrs.imageId)
    if (Array.isArray(n?.content)) n.content.forEach(walk)
  }
  try {
    walk(JSON.parse(content))
  } catch { /* not a note */ }
  return ids
}

/** Where a picture goes in an export: `images/<id>.webp`. */
export const imagePath = (id: string, type: string) => `images/${encodeURIComponent(id)}.${IMAGE_TYPES[type] ?? 'webp'}`
