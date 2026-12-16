# Phase 6 polish (Linux 1.0.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** close the small issues left after the 1.0.0 Linux release (Phase 5 and Phase 6 deferred minors), then ship 1.0.1.

**Architecture:** Fixes go into the files that own each behaviour. No new modules except the shared tab-keyboard helper.

**Tech Stack:** React 19, zustand, TipTap 3, Firebase JS SDK 13, Vitest, Playwright, Electron 45, electron-builder 26, fflate.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md`. Joshua said "continue building this until its done, (quality 1st, 2nd ui / ux) (for linux)".

## Global Constraints

- All Phase 1–6 builder rules still apply:
  - Never await a Firestore write in a UI path. Network-only actions (purge, delete account) may await.
  - Every write goes through `ctx.run`. No transactions.
  - Every write carries `updatedAt` and `syncedAt`.
  - Empty states wait for `loaded && serverSynced` (`serverSynced` already covers "offline with a cached snapshot").
- **firestore.rules must not change.** It is deployed to `lockin-smnn`; any change needs a new deploy approved by Joshua.
- Never `git add -A`, `git add .`, or `git add -f`. Never add `.superpowers/`. An untracked `android/` is in the working tree.
- Copy is plain and short. New copy is given verbatim below.
- Node: prefix commands with `source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && `.
- Suites that must pass before each task's commit:
  - `npm test`
  - `npm run test:emu`
  - `npm run test:e2e`
  - `npm run build`

## Review Focus

- A purge run that tombstones an entry that was never trashed is refused whole by the rules, which blocks every other purge in the batch.
- Two devices created a second `Weekly reviews` root while offline: saving the week's review must not create a third, and must find a week's note under either root.
- Arrow keys on tabs must move focus and selection together, and must not steal arrow keys from inputs inside the tab panel.
- Async zip: the Export button must stay in `Preparing…` until the zip is ready, and a failure must still show the existing error.

---

### Task 1: Data and sync robustness

**Files:**
- Modify:
  - `src/trash/purgeRepo.ts`
  - `src/review/reviewNote.ts`
  - `src/auth/authService.ts` (or wherever `signOutAndClear` clears local keys)
  - `src/trash/usePurgeOnStart.ts`
  - `src/account/exportData.ts` and its caller in `src/account/YourData.tsx`
  - `scripts/check-linux-install.sh`
- Test:
  - `tests/emulator/purgeRepo.test.ts`
  - `tests/unit/reviewNote.test.ts`
  - the existing tests for sign-out, `usePurgeOnStart` and export (or new ones beside them)

Requirements:
1. **purgeRepo: one entry query per log.** The purge must read a log's entries once and use that single result both to trash the live ones and to tombstone them. Today `logEntryRefs` and `trashLiveEntries` run the same query twice.
   - Test: an entry that does not exist at the time of the single read is not tombstoned. The batch is not refused.
2. **purgeRepo: big OJT logs are purged in chunks.** Today a log whose entries plus one exceed the remaining cap is skipped on every run, so it is never purged.
   - Fix: tombstone up to the remaining cap of its entries this run, after trashing them first as now. Tombstone the log itself only in a run where no live or trashed entries of it remain.
   - Test (emulator):
     - Purging a log with 150 expired entries at cap 100 over two runs leaves the log and all 150 entries as tombstones.
     - The first run tombstones no more than 100 docs.
3. **reviewNote: tolerate duplicate roots.** When more than one live root page is titled `Weekly reviews`:
   - `findReviewNote` and `saveReview` look for the week's note under every such root.
   - A new week's note goes under the oldest root (smallest `createdAt`, ties broken by id).
   - Never create another root when one exists.
   - Unit tests cover all three.
4. **Logout clears the Sunday auto-open key.** `signOutAndClear` removes `localStorage['lockin.review.autoOpened']` (`AUTO_OPEN_KEY`), so the next account on the device still gets its Sunday auto-open.
   - Test.
5. **Purge waits for the stores.** `usePurgeOnStart` starts its 10 s timer only once the pages and tasks stores report `loaded`, not at mount. The trash stores are those the purge covers; at minimum pages and tasks.
   - It still runs at most once per app start, and still only when online.
   - Test with fake timers: no purge before loaded; one purge 10 s after loaded.
6. **Export zips asynchronously.** Use fflate's async `zip` (callback, wrapped in a Promise) instead of `zipSync`, so the window does not freeze on a large account.
   - `Preparing…` stays shown until the zip resolves.
   - On error the existing `Could not prepare the export. Try again.` shows.
   - Keep the existing export tests green.
7. **check-linux-install.sh: require `ss`.** If `command -v ss` fails, print `ss not found. Install iproute2.` and exit 1 before docker starts. A missing `ss` must not mean "port free".

Commit: `fix: purge reads entries once and chunks big logs, review roots, logout key, async export`.

---

### Task 2: UI and UX polish

**Files:**
- Create: `src/ui/tabKeys.ts`
- Modify:
  - `src/templates/TemplatesView.tsx`
  - `src/tasks/TasksView.tsx`
  - `src/templates/templatesStore.ts` (or where the own-templates list is selected)
  - `src/notes/VersionHistoryView.tsx`
  - `src/notes/SearchDialog.tsx`
- Test: unit tests beside the existing ones for each view.

Requirements:
1. **Tab keyboard navigation (WAI-ARIA tabs, automatic activation).** `tabKeys(e, index, count): number | null` returns the new index for ArrowRight and ArrowLeft (both wrapping), Home and End, and null for any other key.
   - Templates and Tasks tabs use roving tabindex (`tabIndex={selected ? 0 : -1}`), select the new tab and move focus to it.
   - Only keydowns on the tab buttons themselves are handled.
   - Tests: ArrowRight from the last tab wraps to the first and focuses it; Home and End work.
2. **Own templates sorted** by name, case-insensitive (`localeCompare` with `sensitivity: 'base'`), ties broken by `createdAt`. Built-in templates keep their order.
   - Test.
3. **Version history: unknown note.** When the pages store is loaded and synced (`loaded && serverSynced`) and no live page has the route id, show `This note no longer exists.` with the existing `Back to note` button replaced by a link `Back to notes` to `/notes`. Show no list.
   - Test.
4. **Version history: no duplicate copy on restore.** When restoring, if the current text (`pendingContent ?? store content`) is JSON-equal to the newest saved copy, skip saving the "before" copy and still restore.
   - Test.
5. **Search: loading state.** While the pages store is not `loaded && serverSynced` and the query has no results, show `Loading notes…` instead of `No matching notes`.
   - Test.

Commit: `fix: tab arrow keys, sorted templates, history edge cases, search loading`.

---

### Task 3: Release 1.0.1

**Files:**
- Modify: `package.json` and `package-lock.json` (version `1.0.1`), and the `docs/SETUP.md` install command filename.

Steps:
- Bump the version with `npm version 1.0.1 --no-git-tag-version`.
- Run `npm run dist:linux`. Expected: `release/LockIN-1.0.1-amd64.deb` exists.
- Run `npm run check:linux`. Expected: `PASS: clean install renders the login screen`.
- Run `npm run check:export`. Expected: `PASS: export saved a …-byte zip from the Electron app`.
- Run `npm run tour`, and read at least these shots: d-templates, p-templates, d-history, d-search-empty and d-trash.

Commit: `chore: release 1.0.1`.
