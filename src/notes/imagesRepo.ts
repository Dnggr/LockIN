import { collection, doc, getDoc, getDocFromCache, serverTimestamp, setDoc } from 'firebase/firestore'
import { isLocalMode } from '../firebase/mode'
import type { RepoCtx } from '../sync/collectionSync'
import { isImageData, MAX_IMAGE_CHARS, toDataUrl, type ImageData } from './imageData'

const MAX_SIDE = 1600
/** Pictures kept in memory, the latest shown last. The rest are read again from the device. */
const KEEP = 30
const loaded = new Map<string, ImageData>()

function keep(id: string, image: ImageData): void {
  loaded.delete(id)
  loaded.set(id, image)
  if (loaded.size > KEEP) loaded.delete(loaded.keys().next().value!)
}

export function saveImage(ctx: RepoCtx, image: ImageData): string {
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'images'))
  const now = Date.now()
  const data = { ...image, createdAt: now, updatedAt: now, syncedAt: serverTimestamp() }
  ctx.run(() => setDoc(ref, data))
  keep(ref.id, image)
  return ref.id
}

export const shownBefore = (id: string): ImageData | null => loaded.get(id) ?? null

/**
 * Pictures are fetched when a note shows them, not all at login: then they stay on the device.
 * 'offline': not on this device yet, and there is no connection. 'gone': deleted, or not a picture.
 */
export async function loadImage(ctx: RepoCtx, id: string): Promise<ImageData | 'offline' | 'gone'> {
  const known = loaded.get(id)
  if (known) return known
  const ref = doc(ctx.db, 'users', ctx.uid, 'images', id)
  let snap = await getDocFromCache(ref).catch(() => null)
  if (!snap?.exists()) {
    if (isLocalMode()) return 'gone'
    try {
      snap = await getDoc(ref)
    } catch {
      return 'offline'
    }
  }
  const d = snap.data()
  if (!d || !isImageData(d.data)) return 'gone'
  const image = { data: d.data, type: String(d.type), width: Number(d.width) || 0, height: Number(d.height) || 0 }
  keep(id, image)
  return image
}

const encode = async (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality))

/**
 * Shrinks a picture until it fits. Always drawn anew, so where and when a photo was taken is not stored.
 * Throws when the file is no picture this device can read.
 */
export async function prepareImage(file: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(file)
  try {
    for (const side of [MAX_SIDE, 1200, 800, 500]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const g = canvas.getContext('2d')
      if (!g) throw new Error('no canvas')
      g.imageSmoothingQuality = 'high'
      g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.85, 0.65]) {
        let blob = await encode(canvas, 'image/webp', quality)
        if (blob?.type !== 'image/webp') {
          // This browser writes no WebP. JPEG has no transparency: white behind it, not black.
          g.globalCompositeOperation = 'destination-over'
          g.fillStyle = '#fff'
          g.fillRect(0, 0, canvas.width, canvas.height)
          blob = await encode(canvas, 'image/jpeg', quality)
        }
        if (!blob) throw new Error('could not encode')
        const data = toDataUrl(new Uint8Array(await blob.arrayBuffer()), blob.type)
        if (data.length <= MAX_IMAGE_CHARS) return { data, type: blob.type, width: canvas.width, height: canvas.height }
      }
    }
    throw new Error('too large')
  } finally {
    bitmap.close()
  }
}
