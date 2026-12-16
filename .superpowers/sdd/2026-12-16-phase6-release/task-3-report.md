# Task 3 report: Trash 30-day purge and Delete forever

Commit ae78968 `feat: trash keeps items for 30 days`.

## Implementation
- src/trash/purgeRepo.ts: `TRASH_DAYS`, `purgeExpired(ctx, now, cap=100)`, `deleteForever(ctx, kind, id)`. Per collection (pages, tasks, habits, goals, quotes, templates) queries `deletedAt < now-30d`, then re-checks `typeof deletedAt === 'number' && < cutoff` on the doc data before deleting. A page's versions are deleted in the same awaited batch as the page (versions listed first); a page whose versions+1 would exceed the cap is skipped whole, so a page is never split from its history.
- deleteForever refuses a doc with non-numeric deletedAt (live). For pages it also removes descendants with the same deletedAt (walks parentId among pages with that deletedAt), with their versions. Later-trashed or earlier-trashed children are untouched.
- src/trash/usePurgeOnStart.ts: 10 s timer after session mount, online only, errors swallowed, mounted in PagesSession (AuthGate).
- TrashView: new 30-day note, per-item `Delete forever` with inline confirm `Delete forever? This cannot be undone.` (Delete / Cancel) on notes, tasks, habits, goals, quotes, templates. Fire and forget; store listeners remove items.
- AppShell test string updated to the new note.

## Evidence
- RED: emulator test with purgeRepo.ts absent: "Test Files 1 failed, no tests" (import failure). Unit: with the old TrashView, 3 new tests failed (3 failed | 2 passed).
- GREEN: purgeRepo emulator 6/6; TrashView 5/5; npm test 533/533; test:emu 11 files / 47 tests (run before the type-only test fix, purgeRepo rerun 6/6); build OK; test:e2e 17 passed.
- Emulator tests cover: only >30d deleted (live/10d/29d/31d in all 6 collections + versions), null/missing/string deletedAt untouched, 120 expired -> 100 then 20, versions count toward cap without splitting, deleteForever page+versions+same-batch child only, task delete and live refusal.

## Concerns
- Purge/deleteForever use awaited writeBatch directly (not ctx.run, which returns void), as network-only actions; they bypass the sync badge. The purge ctx passes a no-op-ish run.
- "10 s after stores load" is implemented as 10 s after session mount.
- Sync-cursor remote listeners on other devices may see a delete as a removed doc; not tested multi-device.

## Fix round 1 (Ruling S3a: tombstones)
- purgeRepo: main docs are replaced (setDoc/batch.set, no merge) by `{purgedAt, updatedAt, syncedAt: serverTimestamp()}`; versions are still hard-deleted, listed first in the same ordered batches. The safety re-check (numeric deletedAt under cutoff; deleteForever refuses live) runs before any write. Cap counting unchanged.
- collectionSync.listenLocal drops docs with numeric `purgedAt` before toModel (all stores use it).
- Tests (tests/emulator/purgeRepo.test.ts): existing tests updated to tombstone shape (keys purgedAt/syncedAt/updatedAt); new: tombstone never purged twice, restorePage on a tombstone leaves it hidden from listenLocalPages; two-device: B syncs, closes, A purges, B restarts with cursor past the doc and drops it via the delta listener.
- RED (src stashed): 3 failed | 5 passed. GREEN: 8/8. npm test 533/533, test:emu 49/49, build OK, e2e 17 passed.
- Concern: tombstones stay forever (tiny docs); restore on a tombstone leaves a doc with purgedAt plus deletedAt:null, still hidden.

## Fix round 2
- firestore.rules: owner write rule now requires, for a write carrying purgedAt, that the existing doc is missing, has numeric deletedAt, or is already a tombstone; deletes and ordinary writes unchanged (single match, split into read + write).
- Purge covers hoursLogs and hoursEntries (PURGE_COLLECTIONS); TrashKind unchanged. Expired = deletedAt < cutoff AND server syncedAt Timestamp < cutoff.
- TrashView Delete forever: offline shows `Connect to the internet to delete forever.` (OK dismisses); a failed delete shows `Could not delete. Try again.` and keeps the row.
- Tests: rules (4 new), emulator (8 collections, clock-skew, race with rules + atomic batch), unit (offline, failure). RED with old src/rules: 4 emulator/rules tests failed; the 2 unit tests were written after the implementation (no RED captured).
- GREEN: npm test 535, test:emu 55 (11 files), build OK, e2e 17 passed.
- Concern: existing live docs trashed before this change that lack a Timestamp syncedAt are never purged (safe side).
