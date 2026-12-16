# Phase 6: Release (Linux) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** finish LockIN for a Linux 1.0.0 release. The features still missing from the spec are version history, Ctrl+K search, a 30-day Trash, export and delete account. The desktop Today page gets the layout from the spec sketch. A clean install of the .deb is checked in a fresh Ubuntu container.

**Architecture:** Each feature is a small module beside the code it serves:
- `src/notes/` gets history and search.
- `src/trash/` gets the purge.
- `src/account/` gets export and delete.

Network-only actions (purge, delete account) await their Firestore calls, because they are not offline UI paths. Everything else keeps the never-await rule. The release check is a shell script that installs the built .deb into `ubuntu:24.04` under Xvfb and checks the app renders.

**Tech Stack:** React 19, zustand, react-router HashRouter, Tailwind, TipTap 3, Firebase JS SDK 13, Vitest, Playwright, Electron 45, electron-builder 26, Docker. Adds `fflate` for the export zip.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md`. The relevant sections are:
- §3 Same note edited on two devices (Version history).
- §4 Screens (the desktop sketch).
- §5.2 Notes (search with Ctrl+K, Trash kept for 30 days).
- §6 Security (Export my data, Delete account).
- §6 Free plan budget (Trash emptied in small batches).
- §7 Phase 6 and Tests that must pass before release.

## Scope

Linux only, per Joshua: "focus on linux". The Windows installer is still built by `dist:desktop` but is not checked here. Android stays parked on `phase1-android`.

**Check:** `scripts/check-linux-install.sh` passes: a clean install of `release/LockIN-1.0.0-amd64.deb` on a fresh Ubuntu 24.04 starts and shows the login screen. Release tests 1–5 (§7) pass (1, 2, 4 in e2e; 3 in e2e, added here; 5 in the rules tests).

## Global Constraints

- **Builder rules from Phases 1–5 still apply.**
  - Never await a Firestore write in a UI path.
  - Every write goes through `ctx.run`.
  - No transactions.
  - Every write carries `updatedAt` and `syncedAt`.
  - Delete means setting `deletedAt`, except permanent deletes, which are this phase's purge, Delete forever and Delete account.
  - Dates are local `DateStr`.
  - Empty states wait for `loaded && (serverSynced || !isOnline())`.
- **Never `git add -A` or `git add .`.** An untracked `android/` leftover sits in the working tree. Add explicit paths.
- **Version history copy is exact:**
  - The screen is titled `Version history`.
  - Each item is labelled `<device> · <Mon D, h:mm AM/PM>`.
  - The buttons are `Restore this version` and `Back to note`.
  - The empty text is `No saved versions yet. A copy is saved each time you close the note after editing.`
  - The confirm text is `Replace the current text with this version?`.
- **Search copy is exact:**
  - The sidebar button is `Search` with `Ctrl+K` shown beside it.
  - The input placeholder is `Search notes`.
  - The empty text is `No matching notes`.
- **Trash copy is exact:**
  - The note `Items in Trash are deleted forever after 30 days.`
  - The per-item button `Delete forever`, with the confirm `Delete forever? This cannot be undone.`
- **Settings → Your data copy is exact:**
  - The section heading is `Your data`.
  - The button is `Export my data`, which shows `Preparing…` while it builds.
  - The danger section is `Delete account`.
  - Its explanation is `This deletes all your notes, tasks and logs from the cloud and this device. It cannot be undone.`
  - The confirm field label is `Type DELETE to confirm` and the button is `Delete my account`.
  - Errors:
    - `You are offline. Connect to the internet to delete your account.`
    - `For your safety, log out and log in again, then delete your account.`
- **Collections** (all under `users/{uid}`): `pages` (with subcollection `versions`), `tasks`, `focusSessions`, `health`, `habits`, `goals`, `quotes`, `templates`, `hoursLogs`, `hoursEntries`, and `settings` (prefs).

## Rulings (designer calls, recorded for Joshua)

- **S1 History lives at `/page/:id/history`.** It opens from a `History` button in the note header and from `Version history` in the page's More actions menu in the tree. Restore first saves the current text as a history copy (`saveVersion`), then writes the chosen content with `savePage`, so a restore can itself be undone.
- **S2 Search covers note titles and note text.** Text comes from TipTap JSON. Trashed notes are excluded. Matching is case-insensitive and accent-insensitive (`normalize('NFD')`, diacritics stripped). Every space-separated word must match. Results list title matches first, then text matches; within each group the most recently updated comes first. The limit is 30 results. Each result shows the page title and a snippet of about 80 characters around the first match.
- **S3 The Trash purge runs once per app start,** 10 s after the stores load, and only when online. It permanently deletes items whose `deletedAt` is more than 30 days old (`30 * 86_400_000` ms) in all soft-deleting collections. The limit is 100 documents per run, including a page's `versions`. Health days are never trashed, so they are skipped.
- **S4 Export is one zip,** `lockin-export-YYYY-MM-DD.zip`. It contains `data.json` (every collection, trashed items included, versions included under each page as `versions`, Firestore Timestamps as ISO strings) and `notes/<Root title>/<Child title>.md`. Each Markdown file is the note's content converted from TipTap JSON:
  - headings become `#`;
  - lists become `-`;
  - task items become `- [ ]` / `- [x]`;
  - bold, italic, code, links, blockquotes and code blocks keep their Markdown form.

  File names have `/\:*?"<>|` replaced by `-`, are capped at 80 characters, are deduplicated with ` (2)`, and use `Untitled` when empty. Trashed notes are not written as Markdown. Export reads with `getDocs`, which works offline from the cache. It downloads through an `<a download>` blob link; Electron shows its own save dialog.
- **S5 Delete account requires a recent login.** It checks `getIdTokenResult().authTime` is within the last 5 minutes and that the app is online; otherwise it shows the error copy and changes nothing. It then deletes every document in every collection (versions first), in `writeBatch`es of up to 400, awaited. It then calls `deleteUser`, then `signOutAndClear`. If `deleteUser` still fails, it shows the re-login error. The data is already gone then, and the empty account can be deleted on the next try.
- **S6 Today follows the spec sketch on desktop.** At `md` and up, two columns: Tasks | Health, then Habits | Goals. The quote sits above and the Quick note below, both full width. The phone stays a single column. Goals on Today also show the OJT log's progress as a goal-style row `OJT` with `<total> / <target> h` when a live OJT log exists.
- **S7 Version 1.0.0; the clean-install check is a container.** `check-linux-install.sh` runs Docker `ubuntu:24.04` with `--network host` (newer Chromium ignores `--remote-debugging-address`, so the port stays on 127.0.0.1 and host networking shares it). Inside, it runs `apt-get update && apt-get install -y ./LockIN-1.0.0-amd64.deb xvfb`, then `xvfb-run -a lockin --no-sandbox --remote-debugging-port=9222`. On the host, `check-linux-install.mjs` uses Playwright `chromium.connectOverCDP('http://127.0.0.1:9222')`, retrying for up to 60 s. It finds the page whose URL starts with `app://lockin/` and waits until its body text contains `Log in`. It prints `PASS: clean install renders the login screen` and exits 0; otherwise it prints the reason and exits 1. The container is always removed afterwards.

## Review Focus

1. **Restore can be undone.** After Restore, the version list's newest entry is the text that was replaced. This is pinned in Task 1.
2. **Search does not find trashed notes, and copes with bad content.** A page with invalid or empty `content` JSON is still found by title and never throws. This is pinned in Task 2.
3. **The purge never deletes a live item, or one trashed under 30 days ago.** A run is capped at 100 deletes. This is pinned in Task 3 (emulator).
4. **Delete account changes nothing when it must not.** Offline, or with a stale login, no document is deleted. This is pinned in Task 4 (unit, with mocks).
5. **Export Markdown is correct.** Nested lists, task items, marks, and the title-path de-duplication all come out correctly. This is pinned in Task 4.

---

### Task 1: Version history screen

**Files:** Create `src/notes/VersionHistoryView.tsx`. Modify `src/layout/AppShell.tsx` (route `/page/:id/history`), `src/notes/NoteView.tsx` (`History` button in the header), `src/notes/PageTree.tsx` (More actions → `Version history`). Test with `tests/unit/VersionHistoryView.test.tsx` and extend `tests/unit/PageTree.test.tsx`.

**Interfaces:** Consumes `listVersions(ctx, pageId)` and `saveVersion(ctx, pageId, content, deviceName)` from `src/notes/versionsRepo.ts`, and `savePage`. For the device name, follow the autosaver's `onHistory` in `src/notes/autosaverInstance.ts`. Before restoring, flush the autosaver for that page so pending typing is saved first.

**Layout:**
- On the left (on the phone, above), the list of copies, newest first.
- On the right, a read-only preview of the selected copy, rendered with the same TipTap extensions but `editable: false`.
- `Restore this version`, then the confirm, then navigate to `/page/:id`.
- While `listVersions` is pending, show `Loading…`.
- If it fails offline with nothing cached, show the empty text.

- [ ] Step 1: Write failing tests.
  - The list renders the device and time labels.
  - Selecting an entry shows its text.
  - Restore with Cancel writes nothing.
  - Restore with Confirm calls `saveVersion` with the current content, then `savePage` with the chosen content (Review Focus 1), and navigates.
  - The empty state shows the exact copy.
  - PageTree's More actions → `Version history` navigates to `/page/<id>/history`.
- [ ] Step 2: `npm test`. Expected: FAIL. Step 3: implement. Step 4: `npm test && npm run build`. Expected: PASS.
- [ ] Step 5: Commit `feat: version history screen`.

### Task 2: Search (Ctrl+K)

**Files:** Create `src/notes/searchModel.ts` and `src/notes/SearchDialog.tsx`. Modify `src/layout/AppShell.tsx` (the sidebar `Search` button at the top, above `Today`; on the phone, a search icon button on `/notes` labelled `Search`; a global Ctrl+K / Cmd+K listener that opens the dialog, even from inside the editor). Test with `tests/unit/searchModel.test.ts` and `tests/unit/SearchDialog.test.tsx`.

**Interfaces:**
```ts
export function plainText(content: string): string          // TipTap JSON → text with block breaks; invalid → ''
export interface SearchHit { id: string; title: string; snippet: string; titleMatch: boolean }
export function searchPages(pages: Page[], query: string, limit?: number): SearchHit[]   // S2
```
The plain text is cached per page id and `updatedAt`, so typing a query does not re-parse every note.

**The dialog** is modal (`role="dialog"`, `aria-label="Search"`). It has an input, and results as `role="listbox"` with options. Up and Down move the selection, Enter opens `/page/<id>`, Esc closes, and clicking a result opens it. With an empty query it shows the 8 most recently updated notes.

- [ ] Step 1: Write failing tests.
  - Case and accents: `cafe` finds `Café`.
  - Every word must match.
  - Title matches come before text matches.
  - Trashed notes are excluded.
  - Invalid content is still found by title (Review Focus 2).
  - The snippet contains the match.
  - The dialog handles Ctrl+K, typing, ArrowDown and Enter (navigates), and Esc.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `npm test && npm run build && npm run test:e2e`. Expected: PASS.
- [ ] Step 5: Commit `feat: search notes with Ctrl+K`.

### Task 3: Trash: 30-day purge and Delete forever

**Files:** Create `src/trash/purgeRepo.ts` and `src/trash/usePurgeOnStart.ts`. Modify `src/notes/TrashView.tsx` (the 30-day note; `Delete forever` on each item, using the Phase 4 inline confirm), `src/auth/AuthGate.tsx` (mount the purge hook). Test with `tests/emulator/purgeRepo.test.ts` and extend `tests/unit/TrashView.test.tsx`.

**Interfaces:**
```ts
export const TRASH_DAYS = 30
export async function purgeExpired(ctx: RepoCtx, now: number, cap?: number): Promise<number>  // S3; returns docs deleted; default cap 100
export async function deleteForever(ctx: RepoCtx, kind: 'pages'|'tasks'|'habits'|'goals'|'quotes'|'templates', id: string): Promise<void>  // pages: versions then the page doc (also its trashed descendants that share its deletedAt)
```
Queries use `where('deletedAt', '<', now - 30 days)`. Live docs carry `deletedAt: null`; Firestore excludes null from `<` on numbers, but a test proves it.

- [ ] Step 1: Write failing emulator tests.
  - Seed a live doc, a doc trashed 10 days ago, and a doc trashed 31 days ago, in pages (with 2 versions) and tasks.
  - `purgeExpired` deletes only the 31-day doc and its versions.
  - With 120 expired docs, it deletes exactly 100 and returns 100 (Review Focus 3).
  - `deleteForever` on a page removes its versions.
  - TrashView unit tests: the note copy, and Delete forever with confirm calls `deleteForever`.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `npm test && npm run test:emu && npm run build`. Expected: PASS.
- [ ] Step 5: Commit `feat: trash keeps items for 30 days`.

### Task 4: Export my data and Delete account

**Files:** Create `src/account/exportData.ts`, `src/account/markdown.ts`, `src/account/deleteAccount.ts`, `src/account/YourData.tsx`. Modify `src/layout/SettingsView.tsx` (add `YourData` at the end) and `package.json` (add `fflate`). Test with `tests/unit/markdown.test.ts`, `tests/unit/deleteAccount.test.ts`, `tests/unit/YourData.test.tsx` and `tests/emulator/exportData.test.ts`.

**Interfaces:**
```ts
export function toMarkdown(content: string): string                                   // S4 rules; invalid → ''
export function notePaths(pages: Page[]): Map<string, string>                          // id → 'notes/Root/Child.md' (S4 naming)
export async function buildExport(ctx: RepoCtx): Promise<Uint8Array>                   // zip bytes (fflate zipSync)
export async function deleteAccount(deps: { ctx: RepoCtx; online: () => boolean; authTime: () => Promise<number>; deleteUser: () => Promise<void>; signOut: () => Promise<void>; now?: number }): Promise<'done' | 'offline' | 'relogin'>
```

- [ ] Step 1: Write failing tests.
  - `toMarkdown`:
    - Heading levels 1–3, a bullet list nested 2 deep, an ordered list, task items checked and unchecked, bold/italic/code/link marks, a blockquote and a code block with a language all come out right (Review Focus 5).
    - Invalid input gives `''`.
  - `notePaths`: a duplicate sibling title gets ` (2)`, an illegal character is replaced, an empty title becomes `Untitled`, and trashed pages are omitted.
  - `deleteAccount`:
    - Offline returns `'offline'` and deletes nothing.
    - An `authTime` 6 minutes old returns `'relogin'` and deletes nothing (Review Focus 4).
    - Otherwise, an emulator-backed or mocked batch deletes all collections, then calls `deleteUser` and `signOut`.
  - The emulator export test seeds two pages, a task and a health day. The unzipped `data.json` has them, and `notes/…md` exists.
  - `YourData` shows `Preparing…` while exporting, enables the delete button only when the field reads exactly `DELETE`, and shows each error copy.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `npm test && npm run test:emu && npm run build`. Expected: PASS.
- [ ] Step 5: Commit `feat: export my data and delete account`.

### Task 5: Today layout, release test 3, version 1.0.0 and the Linux clean-install check

**Files:**
- Modify `src/today/TodayView.tsx` (S6), plus `src/today/` and `src/templates/` as needed for the OJT row.
- Create `tests/e2e/release.spec.ts` (release test 3) and `scripts/check-linux-install.sh` + `scripts/check-linux-install.mjs` (S7).
- Modify `package.json` (version `1.0.0`; script `check:linux` = `bash scripts/check-linux-install.sh`) and `docs/SETUP.md` (a Linux install and update section; Export and Delete account).

- [ ] Step 1: Write failing tests.
  - TodayView: at desktop width the two-column grid classes are present, and with a live OJT log Goals shows `OJT` and `17.50 / 486 h`.
  - e2e release test 3: two devices each add 2 glasses offline. Reconnect both, and both show `4 / 8`.
- [ ] Step 2: FAIL. Step 3: implement.
- [ ] Step 4: `npm test && npm run test:emu && npm run test:e2e && npm run build && npm run tour`. Expected: PASS.
- [ ] Step 5: Set the version to 1.0.0. `npm run dist:linux` writes `release/LockIN-1.0.0-amd64.deb`. `npm run check:linux` must print `PASS: clean install renders the login screen`.
- [ ] Step 6: Commit `feat: release 1.0.0 for Linux`.
