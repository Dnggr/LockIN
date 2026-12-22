# Import: restore a backup, bring in Markdown

**Why:** Export exists, but a backup that cannot be restored is not a backup.

## What the user sees

Settings → Your data → **Import**. One file picker (`.zip`, `.json`, `.md`, `.markdown`, `.txt`; several text files at once).
LockIN reads the choice, says what it found, and writes nothing until the user confirms. Afterwards it says what was added and what was left alone.

## Rules

- A zip with a root `data.json`, or `data.json` itself, is a LockIN backup. Any other zip, and loose text files, are Markdown.
- **Backup:** items keep their ids, so links between notes and tasks survive. An item the account already has is never
  overwritten: live stays as it is, trashed stays in Trash (and is reported). Absent and permanently deleted items are written.
  Items that were in Trash when the backup was made are not restored. A second run adds nothing.
  Needs internet: what exists is decided against the server, not a cache that may lag.
- **Markdown:** always new notes, works offline. One file becomes one top-level note; several go under a new note
  "Imported YYYY-MM-DD", so they can be removed together. Folders become nesting. `[[Title]]` becomes a link when a note
  with that title is in the import, or else in the account.
- One bad item or file is skipped and counted; it never stops the rest.
- Limits: 500,000 bytes a note for Markdown (the app's limit; a backup may restore any note Firestore can hold), 300 MB unpacked for a backup, 50 MB of text for Markdown.

## Approaches considered

1. Merge by id, never overwrite (chosen): safe to repeat, cannot lose newer work.
2. Replace the account with the backup: exact, but destroys everything newer than the backup.
3. Restore everything as copies: safe, but duplicates tasks, habits and links.

## Parts

- `src/account/importTypes.ts`: the contract below.
- `src/account/readImport.ts`: files to a `Found` (backup or Markdown), no writes.
- `src/account/restoreBackup.ts`: writes a backup.
- `src/account/fromMarkdown.ts`: Markdown text to a TipTap doc; files to a tree of notes.
- `src/account/importNotes.ts`: writes Markdown notes.
- `src/account/ImportData.tsx`: the screen.
