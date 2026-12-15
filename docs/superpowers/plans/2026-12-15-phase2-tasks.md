# Phase 2: Tasks and Calendar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tasks with estimates and tighter time limits, a month/week calendar with drag-to-reschedule, and "Make task" that turns a note line into a checkbox linked to a real task.

**Architecture:** Tasks live in `users/{uid}/tasks/{id}` and sync exactly like pages: a cache-only listener renders, a `syncedAt` delta listener pulls server changes, writes are never awaited. Phase 1's page-specific listeners become a generic collection sync that pages and tasks both use. Settings that must follow the user across devices (Parkinson %, week start) go in one doc, `users/{uid}/settings/prefs`. A linked note checkbox stores only `taskId`; its checked state is drawn from the task, so ticking in Tasks never rewrites the note.

**Tech Stack:** as Phase 1 (React 19, Vite 8, TS, Tailwind 4, zustand 5, TipTap 3, @dnd-kit, firebase 13, Vitest, Playwright, emulators). No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md` (sections 3, 4, 5.3, 5.4, 5.5, 6, 7). Phase 1 plan: `docs/superpowers/plans/2026-12-15-phase1-offline-core.md`.

## Global Constraints

- All Phase 1 builder rules (spec §3) apply to every new write: never await a Firestore write before updating the screen; no transactions (writeBatch is fine); `updatedAt: Date.now()` and `syncedAt: serverTimestamp()` on every write; delete = set `deletedAt`; writes go through `ctx.run` (SyncTracker).
- Delta cursor per collection: localStorage key `lockin.cursor.<uid>.<collection>` (pages keeps `lockin.cursor.<uid>.pages`). Logout already removes every `lockin.cursor.` key.
- Task document fields (spec §6): `title, notes, priority, deadline, targetDate, estimateMin, limitMin, actualMin, status, reminderAt, repeat, pageId, completedAt, updatedAt, deletedAt` plus `seriesId` and `syncedAt`.
- Dates without time (`deadline`, `targetDate`) are local calendar dates stored as `'YYYY-MM-DD'` strings, never millis.
- `priority`: 0 none, 1 low, 2 medium, 3 high. `status`: `'open' | 'done'`. `repeat`: `'none' | 'daily' | 'weekly' | 'monthly'`.
- Estimate choices: 15, 25, 45, 60, 90 minutes, or custom (1–1440). An estimate is required when the task has a deadline or a target date.
- Time limit = `Math.round(estimateMin * pct / 100)`, pct from settings: 50, 75 (default) or 100. Pre-filled, editable.
- Target suggestion: if the deadline is more than 2 days after today, suggest `today + floor(daysUntilDeadline / 2)`. The user can change it or choose "No target".
- A task's calendar day is `targetDate ?? deadline`. When a target is set, the calendar also shows a small deadline marker on the deadline day.
- Estimate over 90 minutes shows: "Over 90 minutes. Consider splitting it into smaller tasks."
- Make task: `Ctrl+Shift+T` (and a toolbar button). Copy: "Make task", "Open note".
- Settings doc `users/{uid}/settings/prefs`: `{ parkinsonPct: 50|75|100, weekStart: 0|1, updatedAt, syncedAt }`. Defaults 75 and 1 (Monday). Theme stays per-device in localStorage.
- Phone bottom bar: Notes, Tasks, Calendar, More. (Today arrives in Phase 4.)
- Out of scope here (later phases): reminders and the `reminderAt` UI (Phase 3), focus timer, "time ran out" prompt, +10 min, learning from actual time (Phase 3), search.

## Rulings (designer calls, recorded for Joshua)

- R1 Repeat: completing a repeating task marks it done and, in the same writeBatch, creates the next occurrence with dates shifted by the interval (monthly clamps to the month's last day). Its id is deterministic, `${seriesId}_${nextDate}`, so two devices completing the same task offline produce one next task, not two. The next occurrence is created only if that id is not already in the local tasks store (trashed counts), so tick → untick → tick never resets a next task the user already edited or finished. The next occurrence has `pageId: null`: the note's line stays linked to the finished task.
- R2 Linked line text is copied into the task title once. Later edits to the line or the task title do not sync to each other.
- R3 Deleting a linked line leaves the task. Trashing a task leaves the line as a plain checkbox (it falls back to its own `checked` attribute).
- R4 Dragging on the calendar moves `targetDate` if set, else `deadline`. Dropping on a day after the deadline moves the deadline too.
- R5 Trash gains a Tasks section with Restore, using the same 30-day wording as notes.
- R6 The reminder field is stored as `null` and has no UI until Phase 3.
- R7 Editor drafts: a date, estimate or limit change is held in the editor as a draft and written (date, estimate and limit together, one `updateTask`) only once `validateTask` passes. Title, notes, priority and repeat save on change. A new task started from the calendar "+" is a draft too: nothing is created until it has a title and an estimate.
- R8 Quick add always creates an undated task (it shows under No date, and the Today tab says "Added to No date" for 3 seconds). Dates are set in the editor, where the estimate rule applies.

## Review Focus

1. The app stays open past midnight: Today/Upcoming and the calendar's "today" must update without a reload (re-evaluate on a 60 s tick and on `visibilitychange`).
2. Monthly repeat from the 31st (or Feb 29) must land on the last day of a shorter month, never overflow into the next month.
3. Two devices complete the same repeating task offline, then reconnect: exactly one next occurrence exists.
4. A linked checkbox whose task is missing, trashed, or not yet downloaded must render and toggle without throwing.
5. Every task screen works offline from the cache with no spinner; an empty task list before the first server answer must not show "No tasks" as if final.

---

### Task 1: Generic collection sync

**Files:**
- Create: `src/sync/collectionSync.ts`
- Modify: `src/sync/syncCursor.ts`, `src/notes/pagesRepo.ts`, `src/notes/pagesStore.ts`
- Test: `tests/unit/syncCursor.test.ts`, `tests/emulator/collectionSync.test.ts`

**Interfaces:**
- Produces:
  - `createSyncCursor(storage: Storage, uid: string, collection = 'pages'): SyncCursor` (key `lockin.cursor.<uid>.<collection>`).
  - `listenLocal<T>(ctx: RepoCtx, collection: string, toModel: (s: QueryDocumentSnapshot) => T, cb: (items: T[], hasPendingWrites: boolean) => void, onError?): Unsubscribe`
  - `listenRemoteChanges(ctx: RepoCtx, collection: string, cursor: SyncCursor, onError?, onServerSnapshot?): Unsubscribe`
  - `startCollectionSync<T>(opts: { ctx: RepoCtx; uid: string; collection: string; toModel; onItems(items: T[]): void; onServerSynced(): void }): () => void` — the listener pair, retry after `REMOTE_RETRY_MS`, and the "empty cache but cursor > 0 → resubscribe from zero" recovery, moved out of pagesStore unchanged.
  - `RepoCtx` moves to `src/sync/collectionSync.ts` (re-exported from pagesRepo for existing imports).
- `pagesRepo.listenLocalPages/listenRemoteChanges` and `pagesStore.start` become thin users of these. Behavior must not change.

- [ ] **Step 1:** Add tests: `createSyncCursor(storage, 'u1', 'tasks')` uses key `lockin.cursor.u1.tasks`; default stays `lockin.cursor.u1.pages`. Emulator test: two devices; device A writes a doc to `tasks`, device B's `startCollectionSync` for `tasks` receives it and its cursor key advances; a doc in `pages` does not appear in B's tasks items.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement; refactor pages onto it.
- [ ] **Step 4:** `npm test && npm run test:emu && npm run test:e2e` all pass (Phase 1 e2e proves pages behavior is unchanged).
- [ ] **Step 5:** Commit `refactor: generic collection sync`.

### Task 2: Task model and date/Parkinson helpers (pure)

**Files:**
- Create: `src/tasks/taskModel.ts`, `src/tasks/dates.ts`
- Test: `tests/unit/taskModel.test.ts`, `tests/unit/dates.test.ts`

**Interfaces:**
- Produces (`dates.ts`): `type DateStr = string` (`YYYY-MM-DD`); `todayStr(now?: Date): DateStr` (local); `addDays(d, n)`; `addMonthsClamped(d, n)`; `daysBetween(a, b): number`; `monthGrid(year, month0, weekStart: 0|1): DateStr[][]` (6 weeks × 7); `weekDays(d, weekStart): DateStr[]`.
- Produces (`taskModel.ts`):
  - `interface Task { id; title; notes; priority: 0|1|2|3; deadline: DateStr|null; targetDate: DateStr|null; estimateMin: number|null; limitMin: number|null; actualMin: number|null; status: 'open'|'done'; reminderAt: number|null; repeat: Repeat; pageId: string|null; seriesId: string|null; completedAt: number|null; updatedAt: number; syncedAt: Timestamp|null; deletedAt: number|null }`
  - `taskDay(t): DateStr|null` (= `targetDate ?? deadline`)
  - `limitFor(estimateMin: number, pct: 50|75|100): number`
  - `suggestTarget(today: DateStr, deadline: DateStr): DateStr | null`
  - `needsSplit(estimateMin: number|null): boolean` (> 90)
  - `validateTask(t: Pick<Task,'title'|'deadline'|'targetDate'|'estimateMin'>): string | null` — messages: `"Title is required."`, `"How long should this take? Dated tasks need an estimate."`, `"Target date must be on or before the deadline."`
  - `nextOccurrence(t: Task, today: DateStr): { id: string; data: Omit<Task,'id'|'syncedAt'> } | null` (R1; `pageId` null)
  - `bucket(tasks: Task[], today: DateStr): { today: Task[]; upcoming: Task[]; noDate: Task[]; done: Task[] }` — excludes deleted; today = open with day ≤ today (overdue first, then priority desc, then title); upcoming = open with day > today by day asc; noDate = open with no day by priority desc then updatedAt desc; done by completedAt desc.
  - `isOverdue(t, today): boolean`
  - `TITLE_MAX = 1000`

- [ ] **Step 1:** Tests with exact cases: `limitFor(60,75) === 45`, `limitFor(25,75) === 19`, `limitFor(45,50) === 23`; `suggestTarget('2026-12-15','2026-12-17') === null`, `suggestTarget('2026-12-15','2026-12-18') === '2026-12-16'`, `suggestTarget('2026-12-15','2026-12-25') === '2026-12-20'`; `addMonthsClamped('2027-01-31',1) === '2027-02-28'`, `addMonthsClamped('2028-01-31',1) === '2028-02-29'`, `addMonthsClamped('2028-02-29',12) === '2029-02-28'`; `nextOccurrence` of a weekly task with deadline 2026-12-15 and target 2026-12-14 → deadline 2026-12-22, target 2026-12-21, status open, completedAt null, actualMin null, pageId null (even when the source had one), same seriesId, id `${seriesId}_2026-12-21`; a task without a seriesId uses its own id as seriesId; `repeat:'none'` → null; a repeating task with no dates → next has no dates and id `${seriesId}_${addDays(today,7)}` for weekly; `bucket` ordering cases including an overdue task; `validateTask` all three messages; `monthGrid(2026, 11, 1)[0][0] === '2026-11-30'`; `todayStr(new Date(2026,11,15,23,59))` is `'2026-12-15'` regardless of TZ.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. Dates use `Date` local getters/constructors only; never `toISOString()`.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Commit `feat: task model and date helpers`.

### Task 3: Tasks repo, tasks store, settings prefs

**Files:**
- Create: `src/tasks/tasksRepo.ts`, `src/tasks/tasksStore.ts`, `src/settings/prefsRepo.ts`, `src/settings/prefsStore.ts`
- Modify: `src/auth/AuthGate.tsx` (start/stop both stores with pages)
- Test: `tests/emulator/tasksRepo.test.ts`, `tests/unit/tasksStore.test.ts`, `tests/rules/rules.test.ts` (one case)

**Interfaces:**
- Consumes: Task 1 sync, Task 2 model.
- Produces:
  - `createTask(ctx, input: Partial<TaskInput> & { title: string }): string` (defaults: notes '', priority 0, dates null, estimate/limit/actual null, status 'open', reminderAt null, repeat 'none', pageId null, seriesId null, completedAt null, deletedAt null)
  - `updateTask(ctx, id, patch: Partial<TaskInput>): void` (only given fields, merge; title capped at TITLE_MAX)
  - `setTaskDone(ctx, task: Task, done: boolean, existingIds: ReadonlySet<string>): void` — done: `status:'done', completedAt: now` plus the R1 next occurrence in one batch, skipped when its id is in `existingIds` (the store's ids, trashed included); undone: `status:'open', completedAt:null` (does not delete an already created next occurrence)
  - `trashTask(ctx, id)`, `restoreTask(ctx, id)`
  - `useTasksStore`: `{ tasks: Task[]; loaded; serverSynced; start(uid): () => void; ctx(): RepoCtx }` (same shape as pagesStore)
  - `usePrefsStore`: `{ prefs: { parkinsonPct: 50|75|100; weekStart: 0|1 }; start(uid): () => void; setPrefs(patch): void }` — doc `users/{uid}/settings/prefs`, cache listener plus a plain doc listener (single doc, no cursor); defaults until a doc exists; writes merge.
  - `TaskInput` = the writable Task fields.

- [ ] **Step 1:** Emulator tests: create on device A appears on device B; `setTaskDone` on a weekly task creates exactly one next task; tick → untick → edit the next task's title → tick again leaves that edited title intact; both devices call `setTaskDone` offline (network disabled) on the same task, reconnect, B sees exactly one doc with id `${seriesId}_<date>`; trash/restore round trip; prefs default then set on A, seen on B. Rules test: user 2 cannot read `users/u1/tasks/x` or `users/u1/settings/prefs`. Unit test: tasksStore start/stop cleanup mirrors pagesStore tests (no listener leak on second start).
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. AuthGate starts pages, tasks and prefs together and stops all three on sign-out.
- [ ] **Step 4:** `npm test && npm run test:emu` pass.
- [ ] **Step 5:** Commit `feat: tasks repo and settings prefs`.

### Task 4: Tasks screen

**Files:**
- Create: `src/tasks/TasksView.tsx`, `src/tasks/TaskEditor.tsx`, `src/tasks/TaskRow.tsx`, `src/tasks/useToday.ts`
- Modify: `src/layout/AppShell.tsx` (routes `/tasks`, `/tasks/:id`; sidebar links Tasks, Calendar; bottom bar Notes, Tasks, Calendar, More), `src/layout/SettingsView.tsx` (Parkinson % and week start selects), `src/notes/TrashView.tsx` (Tasks section, R5)
- Test: `tests/unit/TasksView.test.tsx`, `tests/unit/TaskEditor.test.tsx`

**Interfaces:**
- Consumes: Task 2 `bucket`, `validateTask`, `limitFor`, `suggestTarget`, `needsSplit`; Task 3 repo/stores.
- Produces: `useToday(): DateStr` — re-renders on a 60 s interval and on `visibilitychange` when the date changed (Review Focus 1). Route `/tasks/:id` opens the editor; Calendar (Task 5) and notes (Task 6) link to it.

UI:
- Tabs: Today, Upcoming, No date, Done (with counts). Quick add input at top: Enter creates an undated task (R8).
- Row: checkbox (calls `setTaskDone`), title, day label (red "Overdue" when overdue), estimate/limit chip like `60 → 45 min`, priority dot, "Open note" link when `pageId`.
- Editor (side panel on desktop, full screen on phone): title, notes (plain textarea), priority, deadline, target (pre-filled by `suggestTarget` when the deadline is set and the user has not touched target; label "Suggested: halfway to the deadline" with a "No target" button), estimate chips 15/25/45/60/90/Custom, time limit pre-filled by `limitFor` and editable, split hint, repeat, "Open note" link (shows "Note is in Trash" when the page is trashed), Delete. Saving follows R7: title, notes, priority, repeat save on change; date/estimate/limit are a draft written together once valid, and an invalid draft shows the message under the field.
- Before the store's first server answer, an empty tab shows nothing (not "No tasks") unless offline with a non-empty cache (same rule as pages, Review Focus 5).

- [ ] **Step 1:** Tests: tabs bucket correctly from a mocked store; ticking calls `setTaskDone`; editor — setting a deadline 10 days out pre-fills target to day 5 and "No target" clears it; choosing 60 shows limit 45 with pct 75; estimate 120 shows the split hint; setting a deadline without an estimate shows the estimate message and calls no `updateTask` with the date; then picking 45 calls `updateTask` once with deadline, target, estimateMin 45 and limitMin 34; quick add creates an undated task; `useToday` flips at midnight with fake timers.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` passes; `npm run build` passes.
- [ ] **Step 5:** Commit `feat: tasks screen`.

### Task 5: Calendar

**Files:**
- Create: `src/calendar/CalendarView.tsx`, `src/calendar/MonthGrid.tsx`, `src/calendar/WeekList.tsx`, `src/calendar/reschedule.ts`
- Modify: `src/layout/AppShell.tsx` (route `/calendar`)
- Test: `tests/unit/reschedule.test.ts`, `tests/unit/CalendarView.test.tsx`

**Interfaces:**
- Consumes: Task 2 `monthGrid`, `weekDays`, `taskDay`; Task 3 store/repo; Task 4 `useToday`, `/tasks/:id`.
- Produces: `rescheduleTo(t: Task, day: DateStr): Partial<TaskInput>` (R4).

UI: Month / Week toggle, previous/next, "Today" button; week start from prefs. Each day lists its tasks (done ones struck through), a small deadline marker (`⚑ deadline`) on the deadline day of tasks whose target is elsewhere, "+" on a day opens a new-task draft with that deadline in the editor (R7: nothing is created until it has a title and an estimate). Drag a task chip to another day (@dnd-kit; pointer and touch sensors) → `updateTask(rescheduleTo(...))`. Clicking a chip opens `/tasks/:id`.

- [ ] **Step 1:** Tests: `rescheduleTo` — target set → only target moves; no target → deadline moves; target moved past deadline → both become the day. CalendarView renders a task on its target day and the marker on its deadline day; Week view shows 7 days starting Monday by default and Sunday when weekStart 0.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` and `npm run build` pass.
- [ ] **Step 5:** Commit `feat: calendar month and week views`.

### Task 6: Make task from a note line

**Files:**
- Create: `src/notes/linkedTask.ts` (TipTap extension), `src/notes/LinkedTaskItem.tsx` (node view)
- Modify: `src/notes/NoteEditor.tsx` (register extension, toolbar button), `src/notes/NoteView.tsx` (pass pageId)
- Test: `tests/unit/linkedTask.test.tsx`

**Interfaces:**
- Consumes: Task 3 `createTask`, `setTaskDone`, `useTasksStore`.
- Produces: TaskItem gains attribute `taskId: string | null` (rendered as `data-task-id`, parsed back). Command `makeTask()` bound to `Mod-Shift-t`.

Behavior:
- `makeTask` on the current line (paragraph, list item, or unlinked task item): creates a task with title = the line's text (trimmed, capped at TITLE_MAX, "Untitled task" if empty) and `pageId` = this page; turns the line into a task item (inside a task list) with `taskId` set and `checked` from the task. A line already linked does nothing.
- Node view: if `taskId` and the task is in the store and not trashed → checked = `status === 'done'`; clicking calls `setTaskDone` and also sets the node's `checked` attr (normal autosave). Otherwise it behaves as a plain TaskItem using its own `checked` (R3, Review Focus 4). Shows a small "→ Task" link to `/tasks/:id` when linked.
- Ticking in Tasks does not write the note (the view reads the task).

- [ ] **Step 1:** Tests (jsdom TipTap, mocked repo): Ctrl+Shift+T on a paragraph "Send email" calls `createTask` with `{ title: 'Send email', pageId }` and the doc JSON now has a taskItem with that `taskId`; running it again does nothing; with the task's status `done` in the store the checkbox renders checked even though the node attr is false; clicking calls `setTaskDone(task, true)`; with the task missing from the store the checkbox toggles its own attr and no repo call is made; `taskId` survives a JSON round trip through `parseContent`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` and `npm run build` pass.
- [ ] **Step 5:** Commit `feat: make task from a note line`.

### Task 7: Phase 2 end-to-end check

**Files:**
- Create: `tests/e2e/phase2.spec.ts`
- Modify: `tests/e2e/helpers.ts` if needed, `README.md` (features list), `docs/SETUP.md` (nothing new unless required)

- [ ] **Step 1:** e2e (emulators, two browser contexts as in phase1.spec):
  1. Phase check: in a note type "Send report", Ctrl+Shift+T, tick it in the note → open Tasks → Done tab lists "Send report"; untick it in Tasks → the note's checkbox shows unchecked.
  2. Offline: go offline (existing helper), create a dated task with estimate 60 → limit shows 45; reload; it is still there; reconnect; context B sees it in Upcoming.
  3. Calendar: drag the task to another day; its day changes in Tasks.
- [ ] **Step 2:** `npm test && npm run test:emu && npm run test:e2e && npm run build && npm run dist:linux` all pass.
- [ ] **Step 3:** Commit `test: phase 2 end-to-end check`.
