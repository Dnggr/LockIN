import { strFromU8, unzip, unzipSync } from 'fflate'
import { isImageData, toDataUrl } from '../notes/imageData'
import { EXPORT_COLLECTIONS } from './exportData'
import { ImportError, type BackupData, type Found, type TextFile } from './importTypes'

/** Most that one import may unpack to: more would not fit in memory safely. */
export const MAX_IMPORT_BYTES = 300_000_000
/** Text files are turned into notes in the window itself and queue as writes, so they get less. */
export const MAX_TEXT_BYTES = 50_000_000

const isText = (path: string) => /\.(md|markdown|txt)$/i.test(path)
const isZip = (name: string) => /\.zip$/i.test(name)
const isJson = (name: string) => /\.json$/i.test(name)
/** Folders, and files a system or an app leaves behind: not the user's, so not even counted. */
const isNoise = (path: string) => path.endsWith('/') || path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX')
/** A picture of an export: named in its data.json. */
const isPicture = (path: string) => /^([^/]+\/)?images\/[^/]+\.(webp|jpg|png|gif)$/i.test(path)
/** Any picture a note could show. */
const isImage = (path: string) => /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(path)
/** `data.json` at the top, or one folder down when an unpacked export was zipped again. */
const isDataFile = (path: string) => /^([^/]+\/)?data\.json$/i.test(path)

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder().decode(bytes) // also drops a UTF-8 BOM
}

const slashes = (path: string) => path.replace(/\\/g, '/')

/** The wanted files of a zip, and how many others it holds. Sizes are checked before anything is unpacked. */
function unpack(bytes: Uint8Array, room: number): Promise<{ files: Record<string, Uint8Array>; others: number }> {
  return new Promise((resolve, reject) => {
    // Read from the list of contents, nothing is unpacked yet. Pictures that do not fit are left out, not the notes.
    let all = 0
    try {
      unzipSync(bytes, { filter: ({ name, originalSize }) => {
        const path = slashes(name)
        if (!isNoise(path) && (isText(path) || isDataFile(path) || isImage(path))) all += originalSize
        return false
      } })
    } catch {
      reject(new ImportError('unreadable'))
      return
    }
    const wanted = (path: string) => isText(path) || isDataFile(path) || isPicture(path) || (all <= room && isImage(path))
    let total = 0
    let others = 0
    const filter = ({ name, originalSize }: { name: string; originalSize: number }) => {
      const path = slashes(name)
      if (isNoise(path)) return false
      if (!wanted(path)) {
        others++
        return false
      }
      total += originalSize
      return total <= room
    }
    unzip(bytes, { filter }, (err, files) => {
      if (total > room) reject(new ImportError('too-large'))
      else if (err) reject(new ImportError('unreadable'))
      else resolve({ files, others })
    })
  })
}

type Item = Record<string, unknown> & { id: string }

/** Something with an id Firestore accepts as one document name (at most 1,500 bytes). */
export function isItem(v: unknown): v is Item {
  const id = (v as { id?: unknown } | null)?.id
  return (
    typeof v === 'object' && !Array.isArray(v) && typeof id === 'string' && id !== '' && id.length <= 375 &&
    !id.includes('/') && id !== '.' && id !== '..' && !/^__.*__$/.test(id)
  )
}

const isLive = (i: Item) => typeof i.deletedAt !== 'number' && typeof i.purgedAt !== 'number'

/** A LockIN backup, or null when the text is something else. `file` gives the pictures that came with it. */
export function parseBackup(text: string, file: (path: string) => Uint8Array | undefined = () => undefined): Extract<Found, { kind: 'backup' }> | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>
  // Every export has all of them; two are enough to tell it from any other data.json.
  if (!Array.isArray(source.pages) || !Array.isArray(source.tasks)) return null

  const data: BackupData = {}
  let skipped = 0
  for (const kind of EXPORT_COLLECTIONS) {
    const list = Array.isArray(source[kind]) ? (source[kind] as unknown[]) : []
    const items = list.filter(isItem)
    skipped += list.length - items.length
    // What was in Trash then is not brought back.
    data[kind] = [...new Map(items.filter(isLive).map((i) => [i.id, i])).values()]
  }
  data.images = data.images.flatMap(({ file: path, ...image }) => {
    const bytes = typeof path === 'string' ? file(path) : undefined
    const picture = bytes ? toDataUrl(bytes, String(image.type)) : image.data
    if (isImageData(picture)) return [{ ...image, data: picture }]
    skipped++
    return []
  })
  // Hours of a log that is not coming along would have nowhere to show.
  const logs = new Set(data.hoursLogs.map((l) => l.id))
  data.hoursEntries = data.hoursEntries.filter((e) => logs.has(e.logId as string))

  const all = Object.values(data).reduce((n, l) => n + l.length, 0)
  const notes = data.pages.length
  const tasks = data.tasks.length
  return { kind: 'backup', data, counts: { notes, tasks, other: all - notes - tasks }, skipped }
}

/** Reads the chosen files and says what they hold. Writes nothing. */
export async function readImport(files: File[]): Promise<Found> {
  if (files.reduce((n, f) => n + f.size, 0) > MAX_IMPORT_BYTES) throw new ImportError('too-large')
  const texts: TextFile[] = []
  const pictures = new Map<string, Uint8Array>()
  const backups: Extract<Found, { kind: 'backup' }>[] = []
  let room = MAX_IMPORT_BYTES
  let skipped = 0

  for (const file of files) {
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await file.arrayBuffer())
    } catch {
      throw new ImportError('unreadable') // moved or deleted since it was chosen
    }
    if (isZip(file.name)) {
      const { files: inside, others } = await unpack(bytes, room)
      room -= Object.values(inside).reduce((n, b) => n + b.length, 0)
      const dataFile = Object.keys(inside).find((p) => isDataFile(slashes(p)))
      const top = dataFile === undefined ? '' : slashes(dataFile).slice(0, -'data.json'.length)
      const byPath = new Map(Object.entries(inside).map(([p, b]) => [slashes(p), b]))
      const backup = dataFile === undefined ? null : parseBackup(strFromU8(inside[dataFile]), (p) => byPath.get(top + p))
      if (backup) {
        backups.push(backup) // its .md files are copies of the same notes
        continue
      }
      skipped += others + (dataFile === undefined ? 0 : 1)
      for (const [path, b] of Object.entries(inside)) {
        if (path === dataFile) continue
        if (isText(slashes(path))) texts.push({ path: slashes(path), text: decode(b) })
        else if (isImage(slashes(path))) pictures.set(slashes(path), b)
        else skipped++
      }
    } else if (isJson(file.name)) {
      const backup = parseBackup(decode(bytes))
      if (backup) backups.push(backup)
      else if (files.length === 1) throw new ImportError('unreadable')
      else skipped++
    } else if (isText(file.name)) {
      texts.push({ path: file.name, text: decode(bytes) })
    } else if (isImage(file.name) && files.length > 1) {
      pictures.set(file.name, bytes)
    } else if (files.length === 1) {
      throw new ImportError('unreadable')
    } else {
      skipped++
    }
  }

  if (backups.length > 0) {
    // One backup at a time: which of two wins, or what to do with loose notes, is not ours to guess.
    if (files.length > 1) throw new ImportError('unreadable')
    const { counts } = backups[0]
    if (counts.notes + counts.tasks + counts.other === 0) throw new ImportError('empty')
    return backups[0]
  }
  if (texts.length === 0) throw new ImportError('empty')
  if (texts.reduce((n, t) => n + t.text.length, 0) > MAX_TEXT_BYTES) throw new ImportError('too-large')
  return { kind: 'markdown', files: texts, pictures, skipped }
}
