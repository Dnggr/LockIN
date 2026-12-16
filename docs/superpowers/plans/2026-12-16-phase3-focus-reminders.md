# Phase 3 (Linux first): Focus Timer and Reminders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A focus timer (task countdown with the Parkinson's Law prompt, plus a free 25/5 Pomodoro) and desktop reminders that fire while LockIN runs, including when it is closed to the tray, with an option to start LockIN at login.

**Architecture:** Timer state is a pure model (`src/focus/timerModel.ts`) persisted per device in `localStorage` and driven by a zustand store. Finished sessions are written to `focusSessions` and added to the task's `actualMin` with Firestore `increment()`. The renderer turns tasks and the running timer into a list of `ScheduleItem`s and pushes it over IPC. The Electron main process checks that list every 15 s, which is never throttled and survives sleep, and shows native notifications. Main also owns the tray, close-to-tray and autostart.

**Tech Stack:** React 19, zustand, Firebase JS SDK 13 (Firestore offline cache), Electron 45, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md` (§5.5 items 4–5, §5.6, §5.11, §6 `focusSessions`, §7 Phase 3)

## Scope (Joshua, 2026-12-16)

Phase 3 is built for **Linux desktop first** (Windows gets the same Electron code; it is built but untested). The **Android half** of §5.11 (reminders scheduled on the phone, Test reminder guide for battery limits) and the spec's Phase 3 check ("phone reminder fires in airplane mode") are **deferred** until the Android work resumes (branch `phase1-android`). The Phase 1 two-device check is still owed. Web gets the timer but **no reminders**: the spec lists only Android and Windows/Linux.

**Phase 3 check (Linux, replaces the phone check for now):** (1) a task reminder fires while LockIN is closed to the tray; (2) start a task timer, quit LockIN from the tray, reopen it: the remaining time is correct; (3) let the time run out: the prompt appears and Done records the time on the task.

## Global Constraints

- All Phase 1/2 builder rules apply: never await a Firestore write in a UI path; writes go through `ctx.run` (SyncTracker); no transactions (`writeBatch` and `increment()` are fine: both work offline); `updatedAt: Date.now()` and `syncedAt: serverTimestamp()` on every write; delete = set `deletedAt`.
- `focusSessions/{id}` (auto-ID) fields: `taskId: string | null, startedAt: number, endedAt: number, minutes: number, updatedAt, syncedAt, deletedAt: null`. Times are epoch ms. Write-only in this phase (no listener, no cursor). The weekly review (Phase 5) adds the reader.
- Timer limit for a task: `task.limitMin ?? task.estimateMin ?? 25` minutes. The extension is `+10 min`, **once per timer**.
- Pomodoro: work `25` min, break `5` min. A work block ending records a session (`taskId: null`) and starts the break automatically. The break ending clears the timer; the next block needs **Start**.
- Recorded minutes = `Math.round(min(elapsedMs, limitMs + extensionMs + 30 * 60_000) / 60_000)` (R3). Pauses do not count. Sessions under 1 minute are not written.
- Learning (§5.5.5): consider the last `20` done, non-deleted tasks (by `completedAt` desc) with `estimateMin > 0` and `actualMin > 0`. With at least `5` of them, `ratio = Σ actualMin / Σ estimateMin`. If `ratio >= 1.2`, the time limit stops tightening (effective pct = `100`) and the app shows `Your tasks usually take ${ratio.toFixed(1)}x your estimate.`
- Copy, exact: `Start`, `Pause`, `Resume`, `+10 min`, `Finish early`, `Stop`, `Time's up.`, `Done`, `Split the task`, `Timer running`, `Focus`, `Start Pomodoro`, `Break`, `Remind me`, `Clear`, `Test reminder`, `Reminders are working.`, `Keep LockIN running in the tray when the window is closed`, `Start LockIN when I log in`.
- Reminders fire once per device per `(taskId, reminderAt)`. A reminder missed while the app was closed fires at the next launch if it is at most `24 h` late. It never fires again after that. A reminder for a done or trashed task never fires.
- `localStorage` keys: `lockin.timer` (running timer). Logout removes it with the cursor keys.
- Electron preload stays sandboxed: it may only import `electron`. Every bridge method is mirrored in `DesktopBridge` (`src/platform.ts`).
- Never `git add -A` or `git add .`: an untracked `android/` leftover sits in the working tree. Add explicit paths.

## Rulings (designer calls, recorded for Joshua)

- **R1 Per-device timer.** The running timer lives in `localStorage` on the device that started it. It is not synced. A task timed on the PC is not visible as "running" on the phone. Its *result* (session plus `actualMin`) syncs.
- **R2 `actualMin` via `increment()`.** Each finished session adds its minutes with `increment(minutes)`, so two devices' sessions add up and never overwrite each other.
- **R3 Forgotten timer guard.** Time keeps counting after it runs out, until the user answers the prompt, but at most 30 minutes past the limit counts. This keeps an overrun visible to the learning rule without letting a forgotten timer record hours.
- **R4 Finish actions.** `Done` and `Finish early` record the session and mark the task done. `Stop` records the session and leaves the task open. `Split the task` records the session, marks the task done and opens a new-task draft titled `${title} (part 2)` with the same deadline (estimate empty, so R7 of Phase 2 makes the user choose one).
- **R5 One timer at a time.** While a timer exists, every `Start` button is disabled and reads `Timer running`.
- **R6 Repeat keeps the reminder.** `nextOccurrence` moves `reminderAt` by the same interval in local time (daily +1 day, weekly +7, monthly +1 month clamped, same clock time) instead of clearing it.
- **R7 Notifications from main.** The Electron main process schedules and shows notifications, because a hidden window's timers are throttled. The renderer only pushes the list. The timer's end is a schedule item too, so `Time's up` notifies while LockIN is in the tray. Clicking a notification shows the window and opens the task (or Focus).
- **R8 Close to tray (default on).** Closing the window hides LockIN to the tray, and edits are flushed as on close. **Quit** in the tray menu runs the existing flush handshake and exits. The tray has a context menu (`Open LockIN`, `Quit`), because tray clicks are unreliable on Linux. A second launch from the app menu shows the window: this matters on GNOME without the AppIndicator extension, where the tray icon may not show. With the setting off, closing quits as today.
- **R9 Autostart.** Off by default. Linux writes `~/.config/autostart/lockin.desktop` (`Exec` = `$APPIMAGE` or the executable, plus `--hidden`). Windows uses `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })`. `--hidden` starts with the window loaded but not shown, only when close-to-tray is on.
- **R10 Device settings in main.** Close-to-tray lives in `<userData>/desktop-settings.json`, because main needs it at close time. Autostart's state is read from the OS (the file or the login item).

## Review Focus

1. **Clock jumps and sleep:** the laptop sleeps for an hour with a timer running or a reminder due. On wake, the remaining time is right (computed from saved times, never a decrementing counter), and the reminder fires once. Pinned in Task 1 (`remaining after a long gap`) and Task 5 (`dueNow` after a gap).
2. **Relaunch must not re-fire:** quit and relaunch with a past reminder that already fired: no second notification. Pinned in Task 5 (fired store survives reload; ids include `reminderAt`).
3. **Changing a reminder re-arms it:** after a reminder fires, moving it to a later time fires again at the new time. Pinned in Task 5 (id = `task:${id}@${reminderAt}`).
4. **Account switch:** logout reloads the renderer, and main must drop the old account's schedule before the login screen shows. Pinned in Task 5 (schedule cleared on `did-start-loading`).
5. **Quit from tray with unsaved typing:** text typed within 2 s before Quit is in the local queue after relaunch. Pinned in Task 6 (quit goes through the close handshake; manual check step).

---

### Task 1: Timer model and learning (pure)

**Files:**
- Create: `src/focus/timerModel.ts`
- Modify: `src/tasks/taskModel.ts` (learning helpers; R6 reminder shift in `nextOccurrence`)
- Test: `tests/unit/timerModel.test.ts`, `tests/unit/taskModel.test.ts` (extend)

**Interfaces:**
- Produces (`src/focus/timerModel.ts`):
  ```ts
  export const EXTEND_MS = 10 * 60_000
  export const OVERRUN_CAP_MS = 30 * 60_000
  export const POMODORO_WORK_MIN = 25
  export const POMODORO_BREAK_MIN = 5
  export type TimerKind = 'task' | 'work' | 'break'
  export interface TimerState {
    kind: TimerKind
    taskId: string | null        // null for work/break
    title: string                 // task title, or 'Focus' / 'Break'
    startedAt: number             // wall clock of the first start
    limitMs: number
    extended: boolean             // +10 used
    runningSince: number | null   // null while paused
    elapsedMs: number             // counted before runningSince
  }
  export function startTimer(kind: TimerKind, taskId: string | null, title: string, limitMin: number, now: number): TimerState
  export function pauseTimer(s: TimerState, now: number): TimerState    // no-op if paused
  export function resumeTimer(s: TimerState, now: number): TimerState   // no-op if running
  export function extendTimer(s: TimerState): TimerState                // no-op if already extended
  export function elapsedMs(s: TimerState, now: number): number
  export function remainingMs(s: TimerState, now: number): number       // may be negative
  export function isUp(s: TimerState, now: number): boolean             // remainingMs <= 0
  export function endsAt(s: TimerState): number | null                  // null while paused
  export function recordedMinutes(s: TimerState, now: number): number   // R3 cap, Math.round
  export function timerLimitMin(t: Pick<Task, 'limitMin' | 'estimateMin'>): number  // limitMin ?? estimateMin ?? 25
  ```
- Produces (`src/tasks/taskModel.ts`):
  ```ts
  export function estimateRatio(tasks: Task[]): number | null   // null below 5 samples
  export function effectivePct(pct: 50 | 75 | 100, ratio: number | null): 50 | 75 | 100  // 100 when ratio >= 1.2
  export function learningMessage(ratio: number | null): string | null
  export function shiftReminder(reminderAt: number, repeat: Exclude<Repeat, 'none'>): number
  ```

- [ ] **Step 1: Write the failing tests**
  - `startTimer` → `runningSince === now`, `elapsedMs === 0`, `limitMs === limitMin * 60_000`, `extended === false`.
  - `remaining after pause and resume`: start at 0 with 25 min, pause at 10 min, resume at 70 min, check at 80 min → `remainingMs === 5 * 60_000`.
  - `remaining after a long gap`: start at 0 with 25 min, check at 3 h → `isUp === true`, `remainingMs === 25*60_000 - 3*3600_000`.
  - `extendTimer` adds 10 min once: twice → `remainingMs` grew by exactly `EXTEND_MS`.
  - `endsAt` = `runningSince + remainingMs(s, runningSince)`; `null` when paused.
  - `recordedMinutes`: 12.4 min elapsed → `12`; limit 25, elapsed 3 h → `55` (25 + 30 cap); extended, limit 25, elapsed 3 h → `65`.
  - `timerLimitMin({limitMin: 45, estimateMin: 60})` → 45; `({limitMin: null, estimateMin: 60})` → 60; both null → 25.
  - `estimateRatio`: 4 qualifying tasks → `null`; 5 tasks each estimate 10, actual 14 → `1.4`; tasks with `actualMin` null or 0, `status 'open'`, or `deletedAt` set are ignored; only the 20 most recent by `completedAt` count.
  - `effectivePct(75, 1.4)` → 100; `effectivePct(75, 1.1)` → 75; `effectivePct(50, null)` → 50. `learningMessage(1.4)` → `'Your tasks usually take 1.4x your estimate.'`; `learningMessage(1.1)` and `(null)` → `null`.
  - `shiftReminder`: daily keeps the local clock time across a month end; monthly from Jan 31 09:00 → Feb 28/29 09:00 (local). `nextOccurrence` of a daily task with `reminderAt` set returns `reminderAt` shifted by one day. With `reminderAt` null it stays null.
- [ ] **Step 2:** `npm test -- tests/unit/timerModel.test.ts tests/unit/taskModel.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. `shiftReminder` builds a local `Date`, shifts the date part (reuse `addDays`/`addMonthsClamped` on the `YYYY-MM-DD` part from `src/tasks/dates.ts`), and keeps hours and minutes.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: timer model and estimate learning`.

### Task 2: Focus sessions and timer store

**Files:**
- Create: `src/focus/focusRepo.ts`, `src/focus/timerStore.ts`
- Modify: `src/auth/authService.ts` (logout also removes `lockin.timer`)
- Test: `tests/unit/timerStore.test.ts`, `tests/emulator/focusRepo.test.ts`, `tests/unit/authService.test.ts` (extend)

**Interfaces:**
- Consumes: Task 1 model; `RepoCtx` (`src/sync/collectionSync.ts`); `setTaskDone(ctx, task, done, existingIds)` (`src/tasks/tasksRepo.ts`); `useTasksStore`.
- Produces:
  ```ts
  // focusRepo.ts
  export function recordSession(ctx: RepoCtx, s: { taskId: string | null; startedAt: number; endedAt: number; minutes: number }): void
  // one writeBatch: new focusSessions doc + (taskId ? update tasks/{taskId} actualMin: increment(minutes), updatedAt, syncedAt) ; skipped entirely when minutes < 1

  // timerStore.ts
  interface TimerStore {
    timer: TimerState | null
    now: number                        // refreshed every 1 s while a timer exists (for rendering)
    startTask(task: Task): void        // no-op if a timer exists (R5)
    startPomodoro(): void
    pause(): void; resume(): void; extend(): void
    finish(action: 'done' | 'stop' | 'split'): { splitFrom: Task } | null   // R4; 'done' also covers Finish early
    tick(now: number): void            // pomodoro work→break→clear transitions; persists
  }
  export const useTimerStore: UseBoundStore<StoreApi<TimerStore>>
  export const TIMER_KEY = 'lockin.timer'
  ```
- Every state change writes `TIMER_KEY` (JSON, or removes it when `null`). The store loads it on creation, so a reload resumes the same timer.

- [ ] **Step 1: Write the failing tests**
  - `timerStore`: `startTask` stores `JSON` under `lockin.timer`, and a second store instance built from the same storage has the same timer. A second `startTask` while running leaves the first timer. `finish('stop')` calls `recordSession` with the recorded minutes and the task id and does not call `setTaskDone`. `finish('done')` calls both. `finish('split')` calls both and returns `{ splitFrom: task }`. A pomodoro `tick` past 25 min records a `taskId: null` session and switches to a `break` timer whose `startedAt` is the work block's `endsAt`. A `tick` past the break's end sets `timer` to `null`. Mock `recordSession` and `setTaskDone`.
  - `focusRepo` (emulator): `recordSession` with `minutes: 12` creates one `focusSessions` doc with the fields in Global Constraints. The task's `actualMin` goes `null → 12 → 20` after a second session of 8. `minutes: 0` writes nothing.
  - `signOutAndClear` removes `lockin.timer`.
- [ ] **Step 2:** `npm test` and `npm run test:emu`. Expected: FAIL.
- [ ] **Step 3:** Implement. The 1 s `now` interval runs only while `timer !== null` and calls `tick`.
- [ ] **Step 4:** `npm test && npm run test:emu`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: focus sessions and timer store`.

### Task 3: Focus UI

**Files:**
- Create: `src/focus/FocusBar.tsx`, `src/focus/FocusView.tsx`, `src/focus/StartButton.tsx`
- Modify: `src/layout/AppShell.tsx` (FocusBar above the routed view; nav item `Focus` → `/focus` on desktop and inside phone More), `src/tasks/TaskRow.tsx` (StartButton on open tasks), `src/tasks/TaskEditor.tsx` (StartButton; learning message; effective pct; `newTitle` for split), `src/tasks/TasksView.tsx` (pass `?title=` through to the editor as `newTitle`), `src/layout/SettingsView.tsx` (learning message under the Parkinson setting)
- Test: `tests/unit/FocusBar.test.tsx`, `tests/unit/TaskEditor.test.tsx` (extend), `tests/e2e/focus.spec.ts`

**Interfaces:**
- Consumes: `useTimerStore` (Task 2); `estimateRatio`, `effectivePct`, `learningMessage` (Task 1); `NEW_TASK_ID` route `/tasks/new?deadline=…` (Phase 2).
- Behaviour:
  - `StartButton({ task })`: `Start` → `startTask(task)`. Disabled with label `Timer running` when any timer exists (R5). Hidden for done tasks.
  - `FocusBar`: hidden when no timer. Shows title and `mm:ss` remaining (`h:mm:ss` from 1 h). Buttons: `Pause`/`Resume`, `+10 min` (hidden once extended), `Finish early` (task timers), `Stop`. When `isUp` for a task timer, it switches to the prompt `Time's up.` with `Done`, `+10 min` (only if not extended), `Split the task`. Split navigates to `/tasks/new?deadline=<deadline>&title=<encoded "title (part 2)">` (the `deadline` param is left out when null).
  - `FocusView` (`/focus`): `Start Pomodoro` (disabled per R5), the running timer's state, and during a break the label `Break`.
  - TaskEditor: the limit is pre-filled with `limitFor(est, effectivePct(pct, estimateRatio(tasks)))`. When `learningMessage` is non-null it shows under the limit field. The same message shows in Settings under the Parkinson % control.

- [ ] **Step 1: Write the failing tests**
  - `FocusBar` (fake timers, store seeded): running 25 min task timer at 10 min → `15:00`. Click `Pause`, advance 5 min → still `15:00`. At time up → `Time's up.` with `Done`, `+10 min`, `Split the task`. After `+10 min` is used, the prompt has no `+10 min`.
  - `TaskEditor`: with 5 done tasks at ratio 1.4 and pct 75, choosing estimate 60 pre-fills limit `60` and shows `Your tasks usually take 1.4x your estimate.` A new-task route with `newTitle` pre-fills the title.
  - e2e `focus.spec.ts` (Playwright, emulator, `page.clock`): create a dated task (estimate 25 → limit 19). Press `Start` → the bar shows `19:00`. Reload → still running with the right time. Advance 19 min → `Time's up.` Press `Done` → the task is in Done, and its row shows the actual time.
- [ ] **Step 2:** Run the three. Expected: FAIL.
- [ ] **Step 3:** Implement. Reuse the existing estimate chip style for the actual time (`actual 19 min`) on done rows.
- [ ] **Step 4:** `npm test && npm run test:e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: focus timer UI`.

### Task 4: Reminder field UI

**Files:**
- Modify: `src/tasks/TaskEditor.tsx`, `src/tasks/TaskRow.tsx`
- Create: `src/reminders/reminderLabel.ts`
- Test: `tests/unit/reminderLabel.test.ts`, `tests/unit/TaskEditor.test.tsx` (extend)

**Interfaces:**
- Produces: `export function reminderLabel(at: number, now: number): string`. Same local day → `HH:MM` (24 h). Otherwise `MMM D HH:MM` (e.g. `Dec 17 09:00`).
- TaskEditor: a `Remind me` field (`<input type="datetime-local">`, local time) plus `Clear`. On an existing task it saves on change (`updateTask(ctx, id, { reminderAt })`), like priority. On a new-task draft it is held with the draft and written on create. TaskRow: open tasks with a reminder show a bell and `reminderLabel`.

- [ ] **Step 1: Write the failing tests:** `reminderLabel` for same day, another day and across a year end. TaskEditor: setting `2026-12-17T09:00` calls `updateTask` with the local epoch ms of that time. `Clear` calls it with `reminderAt: null`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: reminder field`.

### Task 5: Desktop notifications and reminder scheduling

**Files:**
- Create: `electron/reminderSchedule.ts` (pure), `src/reminders/reminderItems.ts` (pure), `src/reminders/reminderSync.ts`
- Modify: `electron/main.ts`, `electron/preload.ts`, `src/platform.ts`, `src/App.tsx` (or wherever the stores start: start `reminderSync` on Electron only), `src/layout/SettingsView.tsx` (`Test reminder` button, Electron only)
- Test: `tests/unit/reminderSchedule.test.ts`, `tests/unit/reminderItems.test.ts`

**Interfaces:**
- Produces (shared shape, declared in both `electron/reminderSchedule.ts` and `src/platform.ts`):
  ```ts
  interface ScheduleItem { id: string; at: number; title: string; body: string; route: string }
  ```
- `electron/reminderSchedule.ts`:
  ```ts
  export const MISSED_WINDOW_MS = 24 * 3600_000
  export const FIRED_KEEP_MS = 7 * 24 * 3600_000
  export const CHECK_EVERY_MS = 15_000
  export function dueNow(items: ScheduleItem[], fired: Record<string, number>, now: number): ScheduleItem[]
  //   at <= now && now - at <= MISSED_WINDOW_MS && !(id in fired)
  export function lateBody(item: ScheduleItem, now: number): string
  //   now - at > 2 min → `${body} (was due at HH:MM)` else body
  export function pruneFired(fired: Record<string, number>, now: number): Record<string, number>
  ```
- `src/reminders/reminderItems.ts`: `export function reminderItems(tasks: Task[], timer: TimerState | null): ScheduleItem[]`
  - Task reminders: open, non-deleted tasks with `reminderAt`. `id: task:${id}@${reminderAt}`, `title: task.title`, `body: 'Reminder'`, `route: /tasks/${id}`.
  - Running timer (`endsAt` non-null): `id: timer:${startedAt}:${kind}:${extended ? 1 : 0}`, `at: endsAt`. A task timer gives `title: "Time's up."`, `body: task title`, `route: /tasks/${taskId}`. Work gives `title: 'Focus block done'`, `body: 'Take a 5 minute break.'`, `route: '/focus'`. Break gives `title: 'Break over'`, `body: 'Start the next block when ready.'`, `route: '/focus'`.
- Bridge additions (`DesktopBridge` + preload): `setReminders(items: ScheduleItem[]): void` (`ipcRenderer.send('reminders:set', items)`), `testNotification(): void`, `onOpenRoute(cb: (route: string) => void): void`.
- Main: keeps `items` in memory and `fired` in `<userData>/reminders-fired.json` (pruned on load). It checks on a `CHECK_EVERY_MS` interval, right after `reminders:set`, and on `powerMonitor` `resume`. Each due item shows `new Notification({ title, body: lateBody(item, now) })` and is marked fired before showing. Clicking a notification shows, restores and focuses the window and sends `app:open-route` with `route`. `items` is cleared on `webContents` `did-start-loading` (Review Focus 4). On Windows call `app.setAppUserModelId('com.lockin.app')`. Set `webPreferences.backgroundThrottling: false`.
- `reminderSync`: subscribes to `useTasksStore` and `useTimerStore`, recomputes `reminderItems` and calls `setReminders` only when the JSON differs from the last push. `onOpenRoute` navigates with the app router.
- `Test reminder` shows a notification right away (`LockIN` / `Reminders are working.`) through main.

- [ ] **Step 1: Write the failing tests**
  - `dueNow`: an item due 1 min ago fires. One due in 1 min does not. One due 25 h ago does not (missed window). One in `fired` does not. The same task with a new `reminderAt` (new id) fires even though the old id is in `fired` (Review Focus 3). After a 3 h gap, the due items fire once and a second call with the updated `fired` returns none (Review Focus 1–2).
  - `lateBody`: 1 min late → body unchanged; 2 h late → `Reminder (was due at 07:00)` in local time.
  - `pruneFired` drops entries older than 7 days.
  - `reminderItems`: done, trashed and no-reminder tasks give no items. A paused timer gives no timer item. The ids follow the formats above. Extending a timer changes the timer id, so the new end notifies.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. The fired store is a small JSON read/write helper in main (sync fs is fine; it is tiny).
- [ ] **Step 4:** `npm test && npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: desktop reminders and notifications`.

### Task 6: Tray, close to tray and autostart

**Files:**
- Create: `electron/desktopSettings.ts` (pure helpers + JSON load/save), `src/layout/DesktopSettings.tsx`
- Modify: `electron/main.ts`, `electron/preload.ts`, `src/platform.ts`, `src/main.tsx` (`onHidden` → `autosaver.appHidden()`), `src/layout/SettingsView.tsx` (render `DesktopSettings` on Electron), `electron-builder.yml` (`files` gains `build/icon.png`), `docs/SETUP.md`
- Test: `tests/unit/desktopSettings.test.ts`, `tests/unit/DesktopSettings.test.tsx`

**Interfaces:**
- `electron/desktopSettings.ts`:
  ```ts
  export interface DesktopSettings { keepInTray: boolean; openAtLogin: boolean }
  export const DEFAULT_KEEP_IN_TRAY = true
  export function parseStoredSettings(json: string | null): { keepInTray: boolean }   // bad/missing JSON → default
  export function autostartEntry(exec: string): string
  //   "[Desktop Entry]\nType=Application\nName=LockIN\nExec=\"<exec>\" --hidden\nX-GNOME-Autostart-enabled=true\n"
  export function autostartExec(env: NodeJS.ProcessEnv, execPath: string): string    // env.APPIMAGE ?? execPath
  ```
- Bridge additions: `getDesktopSettings(): Promise<DesktopSettings>`, `setDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>`, `onHidden(cb: () => void): void`.
- Main:
  - Tray: icon from `path.join(app.getAppPath(), 'build', 'icon.png')` resized to 24×24. Tooltip `LockIN`. Context menu `Open LockIN` (show + focus) and `Quit`. It is created at `ready`.
  - Close: if `!quitting && keepInTray`, prevent the default, `win.hide()`, and send `app:hidden` (the renderer flushes via `autosaver.appHidden()`). Otherwise run the existing close handshake.
  - `Quit` and `before-quit` set `quitting = true`, then `mainWindow.close()` runs the existing handshake. `window-all-closed` quits as today.
  - `--hidden` in `process.argv` with `keepInTray` creates the window with `show: false` (loaded, not shown). Otherwise it shows as today. `second-instance` still shows and focuses.
  - Autostart: Linux writes or removes `~/.config/autostart/lockin.desktop` (`app.getPath('home')`). `win32` uses `app.setLoginItemSettings`. Reading `openAtLogin`: the file exists (Linux) / `getLoginItemSettings().openAtLogin` (Windows).
- `DesktopSettings` UI: two checkboxes with the exact copy from Global Constraints, saved on change.
- SETUP.md: a Reminders and tray section (close hides to the tray; Quit is in the tray menu; on GNOME without AppIndicator the icon may not show, so launch LockIN again from the app menu to open it; reminders need LockIN running).

- [ ] **Step 1: Write the failing tests:** `parseStoredSettings(null)` → `{ keepInTray: true }`; `('{"keepInTray":false}')` → false; `('garbage')` → true. `autostartEntry('/opt/LockIN/lockin')` equals the exact string above. `autostartExec({APPIMAGE:'/x.AppImage'}, '/e')` → `/x.AppImage`; without APPIMAGE → `/e`. `DesktopSettings` UI: renders both labels, and toggling calls `setDesktopSettings({ openAtLogin: true })` with a mocked bridge.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run build && npm run test:e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: tray, close to tray and autostart`.

### Task 7: Phase 3 check (Linux, manual with Joshua)

- [ ] **Step 1:** Bump `package.json` `version` to `0.2.0`. `npm run dist:linux`. Joshua installs it: `sudo apt install ./release/LockIN-0.2.0-amd64.deb`.
- [ ] **Step 2:** Set a reminder 2 minutes ahead, close the window (it goes to the tray) → the notification appears. Click it → LockIN opens on the task.
- [ ] **Step 3:** Start a task timer, quit from the tray within 2 s of typing in a note, reopen → the remaining time is right and the typed text is there.
- [ ] **Step 4:** Let a short timer (custom estimate 2 → limit 2) run out with the window in the tray → `Time's up.` notification. Open the window → the prompt is shown. Press `Done` → the task is done with its actual time.
- [ ] **Step 5:** Turn on `Start LockIN when I log in`, log out of the desktop session and log back in → LockIN is in the tray, window hidden.
- [ ] **Step 6:** `npm test && npm run test:emu && npm run test:e2e`. Expected: all PASS. Commit `chore: version 0.2.0`.
