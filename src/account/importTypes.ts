/** Contract between the import parts. See docs/superpowers/specs/2026-12-22-import-design.md. */

/** A text file to import. `path` uses `/`, e.g. `Travel/Cebu.md`. */
export interface TextFile { path: string; text: string }

/** A note made from a Markdown file, before it is written. Parents come before their children. */
export interface ImportedNote {
  /** Unique within one import. */
  key: string
  parentKey: string | null
  title: string
  /** TipTap JSON string. A `noteLink` to another imported note holds that note's `key` as its `pageId`. */
  content: string
}

/** Backup items by collection name, each with its string `id`. Pages also carry `versions`. */
export type BackupData = Record<string, Array<Record<string, unknown> & { id: string }>>

/** What the chosen files hold. Nothing is written yet. */
export type Found =
  | { kind: 'backup'; data: BackupData; counts: { notes: number; tasks: number; other: number }; skipped: number }
  | { kind: 'markdown'; files: TextFile[]; skipped: number }

export type ImportErrorCode = 'unreadable' | 'too-large' | 'empty' | 'offline'
export class ImportError extends Error {
  readonly code: ImportErrorCode
  constructor(code: ImportErrorCode) {
    super(code)
    this.code = code
    this.name = 'ImportError'
  }
}

export interface RestoreResult {
  /** Items written, by the same three groups as `Found.counts`. */
  added: { notes: number; tasks: number; other: number }
  /** Already in the account and left as they are. */
  existing: number
  /** Of `existing`: those now in Trash. */
  inTrash: number
  /** Could not be written (damaged or too large). */
  failed: number
}

export interface MarkdownResult { added: number; failed: number; /** The note to open: the single note, or the "Imported" note. */ openId: string | null }
