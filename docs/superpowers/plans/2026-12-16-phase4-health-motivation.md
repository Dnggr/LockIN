# Phase 4: Health and Motivation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hand-logged health (water, sleep, exercise, mood) with 7- and 30-day charts, motivation (daily quote, own quotes, goals, habits with streaks), and a Today page that brings the day together. All of it works offline.

**Architecture:** Four new Firestore collections (`health`, `habits`, `goals`, `quotes`). Each follows the existing pattern: a repo of write functions through `ctx.run`, a zustand store fed by `startCollectionSync`, and pure model functions for the maths. Writes that two devices may make at the same time use `increment()` (water, goal progress) or merge into map fields (habit check-ins, exercise entries), so concurrent offline edits add up. Charts are hand-made SVG with no new dependency.

**Tech Stack:** React 19, zustand, react-router (HashRouter), Tailwind, Firebase JS SDK 13 (Firestore offline cache), Vitest, Playwright, Electron 45.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md` (§3 rules for the builder, §4 screens, §5.7 Health, §5.8 Motivation, §6 data, §7 Phase 4 and release test 3)

## Scope

Phase 4 per spec §7: logs, charts, quotes, goals, habits, Today page. **Check:** a full day can be logged offline. Joshua tests it on Linux after this phase. Weekly review, templates and search stay in later phases.

## Global Constraints

- Phase 1–3 builder rules apply: never await a Firestore write in a UI path; every write goes through `ctx.run`; no transactions; `updatedAt: Date.now()` and `syncedAt: serverTimestamp()` on every write; delete = set `deletedAt`; dates without time are local `'YYYY-MM-DD'` strings (`src/tasks/dates.ts`: `todayStr`, `addDays`, `daysBetween`); `useToday()` (`src/tasks/useToday.ts`) for anything showing "today", so midnight rolls over.
- Every new collection syncs with `startCollectionSync` (cursor key `lockin.cursor.<uid>.<collection>`, already cleared on logout). Each store is started and stopped in `src/auth/AuthGate.tsx` next to the existing stores.
- **`health/{YYYY-MM-DD}`** (doc id = the local date): `{ date, water: number, sleepStart: 'HH:MM' | null, sleepEnd: 'HH:MM' | null, exercise: { [entryId]: { type: string, minutes: number, at: number } }, mood: 1|2|3|4|5 | null, moodNote: string, updatedAt, syncedAt, deletedAt: null }`. Every write is `setDoc(ref, { date, ...fields, ...stamp }, { merge: true })`, so the first write of a day creates the doc. Missing fields read as: water 0, sleep null, exercise {}, mood null, moodNote ''.
- **Water** changes only by `increment(+1)` / `increment(-1)` (spec §3). The minus button shows only when water > 0. The displayed value is `Math.max(0, water)`.
- **Water goal** lives in `settings/prefs` as `waterGoal` (integer 1–30, default `8`). `Prefs`, `DEFAULT_PREFS` and `coerce` gain it.
- **Sleep** is logged on the date you woke up. `sleepHours(start, end) = ((end - start + 1440) % 1440) / 60` in minutes-of-day, shown with one decimal (`7.5 h`). If start equals end, the result is 0. Both values are needed; otherwise there is no hours value.
- **Exercise** entries are added with an auto id (`doc(collection(...)).id` or `crypto.randomUUID()`) under `exercise.<id>`, and removed with `deleteField()`. Type is free text with the suggestions `Walk`, `Run`, `Gym`, `Bike`, `Sport`, `Other`; minutes are 1–600.
- **Mood** levels, exact copy: `1 Awful`, `2 Bad`, `3 Okay`, `4 Good`, `5 Great`. Pressing the selected level again clears it (null). The note is at most 500 characters and saves on blur.
- **`habits/{id}`**: `{ name, days: number[] (0 = Sunday … 6 = Saturday, sorted, at least one), checkins: { [date]: true }, createdAt, updatedAt, syncedAt, deletedAt }`. Check = `setDoc(ref, { checkins: { [date]: true }, ...stamp }, { merge: true })`. Uncheck = `{ checkins: { [date]: deleteField() } }` with merge.
- **Streak:** walk back from today. Skip days not in `days`. Today counts if it is checked. If today is scheduled and unchecked, the walk starts from the previous scheduled day without breaking the streak. Count checked scheduled days until the first unchecked scheduled day, or until the day before `createdAt`'s local date. Look back at most 366 days.
- **`goals/{id}`**: `{ name, target: number > 0, current: number, unit: string, createdAt, updatedAt, syncedAt, deletedAt }`. The `+1` / `−1` buttons and "Add" amount use `increment(n)`. Editing the number directly sets `current`. Progress = `min(1, current / target)`.
- **`quotes/{id}`** (the user's own): `{ text (1–500 chars), author (0–100 chars), createdAt, updatedAt, syncedAt, deletedAt }`. Built-in quotes live in `src/motivation/builtinQuotes.ts`: at least 60 well-known quotes by authors who died before 1955 (public domain), each `{ text, author }`, with accurate attribution only.
- **Quote of the day:** `list = [...builtin, ...userQuotes sorted by createdAt]`, `index = djb2(date) % list.length`, where `djb2` is the classic string hash (`h = 5381; h = (h * 33) ^ charCode`, kept as an unsigned 32-bit integer).
- **Charts:** 7-day and 30-day toggle ending today, one chart each for water (bars plus a dashed goal line), sleep hours (bars), mood (dots, 1–5 axis) and exercise minutes (bars). Days with no data draw nothing (a gap, not zero). Plain SVG components, no new dependency. **The implementer invokes the `dataviz` skill before writing chart code.**
- **Routes and navigation:** `/today` (Today), `/health`, `/motivation`. `/` redirects to `/today`. The desktop sidebar reads, top to bottom, `Today`, the notes tree, `Tasks`, `Calendar`, `Focus`, `Health`, `Motivation`, `Trash`, `Settings`. The phone bottom bar is `Today`, `Notes`, `Tasks`, `Calendar`, `More`, with Focus, Health, Motivation, Trash and Settings inside More (spec §4).
- **Copy, exact:** `Today`, `Health`, `Motivation`, `Water`, `Sleep`, `Exercise`, `Mood`, `Goal`, `Bedtime`, `Wake time`, `Add exercise`, `Minutes`, `Note`, `7 days`, `30 days`, `Quote of the day`, `Add quote`, `Your quotes`, `Goals`, `Add goal`, `Habits`, `Add habit`, `day streak` (e.g. `6 day streak`), `Quick note`, `Added to Quick notes`, `LockIN only records what you enter. It does not give medical advice.`
- Never `git add -A` or `git add .`: an untracked `android/` leftover sits in the working tree. Add explicit paths.

## Rulings (designer calls, recorded for Joshua)

- **R1 Concurrent-safe writes.** Water and goal progress use `increment()`. Habit check-ins and exercise entries are map entries merged per key. Two devices logging offline therefore both count (release test 3). Other fields (sleep times, mood, names) are last write wins.
- **R2 One health doc per day**, keyed by the local date. Logging for another day uses a date picker on the Health page (default today, back to 30 days ago, not the future).
- **R3 Sleep belongs to the wake-up day.** It is a pair of clock times, not timestamps, so a DST night can be off by one hour.
- **R4 Quick note** creates a new note titled with the typed text (cut to 1000 characters) under a root page titled `Quick notes`. That page is found by title among live root pages, or created. Two devices offline may each create a `Quick notes` page; that is accepted.
- **R5 Deleting** a habit, goal or own quote asks for confirmation inline (`Delete?` → `Delete` / `Cancel`) and sets `deletedAt`. Trash gains a section `Habits, goals and quotes` with Restore, using the same 30-day wording as notes. Built-in quotes cannot be deleted.
- **R6 Today page** shows the date as `Tuesday, Dec 15`, then the quote of the day and today's open tasks (the Tasks page's Today list, with Start buttons). Next come a health strip (water with +, last night's sleep hours, mood buttons), the habits scheduled today with a check box and streak, goal progress bars and the Quick note input. Each section links to its full page.
- **R7 No medical advice:** the Health page shows the disclaimer line once, under the title.

## Review Focus

1. **Two devices add water offline, then both reconnect:** the total includes both. Pinned in Task 1 (emulator test with two devices).
2. **Midnight passes with Today or Health open:** the page moves to the new day, and water added after midnight goes to the new day's doc. Pinned in Task 2 and Task 5 (tests that advance the clock past midnight with `useToday`).
3. **A habit not scheduled today:** it does not show on Today, and it does not break the streak. Pinned in Task 3 (streak tests with gaps on unscheduled days) and Task 5.
4. **Logging for yesterday:** water and mood go to yesterday's doc, and today's doc is untouched. Pinned in Task 2.
5. **Restart offline after logging:** everything logged is still shown from the cache. Pinned in Task 5 (e2e: offline full day, reload, all values present; back online → `Synced`).

---

### Task 1: Health model, repo and store

**Files:**
- Create: `src/health/healthModel.ts`, `src/health/healthRepo.ts`, `src/health/healthStore.ts`
- Modify: `src/settings/prefsRepo.ts` (`waterGoal`), `src/auth/AuthGate.tsx` (start/stop the health store)
- Test: `tests/unit/healthModel.test.ts`, `tests/emulator/healthRepo.test.ts`, `tests/unit/prefsRepo.test.ts` (create if missing; coerce of `waterGoal`)

**Interfaces:**
- Produces:
  ```ts
  // healthModel.ts
  export type Mood = 1 | 2 | 3 | 4 | 5
  export const MOOD_LABELS: Record<Mood, string>          // Awful, Bad, Okay, Good, Great
  export interface ExerciseEntry { id: string; type: string; minutes: number; at: number }
  export interface HealthDay { date: DateStr; water: number; sleepStart: string | null; sleepEnd: string | null; exercise: ExerciseEntry[]; mood: Mood | null; moodNote: string; updatedAt: number }
  export function emptyDay(date: DateStr): HealthDay
  export function sleepHours(start: string | null, end: string | null): number | null
  export function exerciseMinutes(d: HealthDay): number
  export function dayRange(endDate: DateStr, days: number): DateStr[]              // oldest first, includes endDate
  export function series(days: HealthDay[], dates: DateStr[], pick: (d: HealthDay) => number | null): (number | null)[]  // null where no doc
  // healthRepo.ts
  export function toHealthDay(snap: QueryDocumentSnapshot): HealthDay              // exercise map → array sorted by at
  export function addWater(ctx: RepoCtx, date: DateStr, delta: 1 | -1): void
  export function setSleep(ctx: RepoCtx, date: DateStr, sleepStart: string | null, sleepEnd: string | null): void
  export function addExercise(ctx: RepoCtx, date: DateStr, type: string, minutes: number): string   // returns entry id
  export function removeExercise(ctx: RepoCtx, date: DateStr, entryId: string): void
  export function setMood(ctx: RepoCtx, date: DateStr, mood: Mood | null, moodNote?: string): void
  // healthStore.ts
  export const useHealthStore: { days: HealthDay[]; byDate: Record<DateStr, HealthDay>; loaded: boolean; start(uid: string): () => void; ctx(): RepoCtx }
  ```
- `Prefs` gains `waterGoal: number`. `DEFAULT_PREFS.waterGoal = 8`. `coerce` accepts integers 1–30, else 8.

- [ ] **Step 1: Write the failing tests**
  - `sleepHours('23:30', '07:00')` → `7.5`; `('01:00','09:15')` → `8.25`; `('22:00','22:00')` → `0`; a null on either side → `null`.
  - `dayRange('2026-03-02', 7)` → `['2026-02-24', …, '2026-03-02']` (7 dates, crossing a month end).
  - `series` returns `null` for dates with no doc and the picked value otherwise.
  - `exerciseMinutes` sums the entries.
  - `coerce` with `waterGoal: 0`, `31` or `'x'` → 8; `12` → 12.
  - Emulator `two devices add water offline`: device A and B are both offline. A adds water twice, B once. Both reconnect and flush. The server doc has `water === 3` (Review Focus 1).
  - Emulator: `addExercise` on two devices for the same date keeps both entries. `removeExercise` removes only its own. `setMood(ctx, d, 4, 'tired')` then `setMood(ctx, d, null)` leaves `mood: null`. The first `addWater` on a new date creates the doc with `date` and `deletedAt: null`.
- [ ] **Step 2:** `npm test` and `npm run test:emu`. Expected: FAIL.
- [ ] **Step 3:** Implement. Follow `src/tasks/tasksRepo.ts` (stamp, `ctx.run`) and `src/tasks/tasksStore.ts` (`startCollectionSync` with `collection: 'health'`).
- [ ] **Step 4:** `npm test && npm run test:emu`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: health model, repo and store`.

### Task 2: Health page and charts

**Files:**
- Create: `src/health/HealthView.tsx`, `src/health/HealthCharts.tsx`, `src/health/WaterControl.tsx`, `src/health/MoodPicker.tsx`
- Modify: `src/layout/AppShell.tsx` (route `/health` and nav entries per Global Constraints; `/` and `/today` are added in Task 5, so leave `/` as is here)
- Test: `tests/unit/HealthView.test.tsx`, `tests/unit/HealthCharts.test.tsx`

**Interfaces:**
- Consumes: Task 1 (`useHealthStore`, repo functions, model), `usePrefsStore` (`waterGoal`; set via `setPrefsDoc`), `useToday()`.
- `WaterControl({ date })` and `MoodPicker({ date })` are reused by Today (Task 5).
- `HealthView`: title `Health`, the disclaimer line, a date picker (today back to 30 days ago; default today; follows `useToday` while it shows today), then the sections `Water` (count / goal, `+`, `−`, goal editable 1–30), `Sleep` (`Bedtime`, `Wake time` as `<input type="time">`, hours shown), `Exercise` (list with remove, `Add exercise`: type with datalist suggestions + `Minutes`), `Mood` (five buttons with the exact labels, `Note`), then `HealthCharts`.
- `HealthCharts({ endDate })`: `7 days` / `30 days` toggle and the four charts per Global Constraints. Each chart is an `<svg role="img">` with an `aria-label` that summarises it (e.g. `Water, last 7 days`), plus one `<rect>` or `<circle>` per day with data.

- [ ] **Step 1: Write the failing tests**
  - `HealthView`: pressing `+` twice calls `addWater(ctx, today, 1)` twice. Picking yesterday and pressing `+` calls it with yesterday's date (Review Focus 4). `−` is hidden at water 0. Setting `Bedtime` 23:30 and `Wake time` 07:00 shows `7.5 h` and calls `setSleep`. Pressing `Good` calls `setMood(ctx, date, 4)`, and pressing it again calls `setMood(ctx, date, null)`. The disclaimer text is present.
  - Midnight (Review Focus 2): with fake timers at 23:59:30 and today selected, advancing past midnight makes `+` write to the new date.
  - `HealthCharts`: 7 days with data on 3 days renders 3 water bars and a goal line. `30 days` renders up to 30. A day without a doc renders no mark.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Invoke the `dataviz` skill, then implement.
- [ ] **Step 4:** `npm test && npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: health page and charts`.

### Task 3: Motivation model, repos and stores

**Files:**
- Create: `src/motivation/builtinQuotes.ts`, `src/motivation/motivationModel.ts`, `src/motivation/habitsRepo.ts`, `src/motivation/goalsRepo.ts`, `src/motivation/quotesRepo.ts`, `src/motivation/motivationStore.ts`
- Modify: `src/auth/AuthGate.tsx` (start/stop the motivation store)
- Test: `tests/unit/motivationModel.test.ts`, `tests/emulator/motivationRepos.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // motivationModel.ts
  export interface Quote { id: string | null; text: string; author: string; createdAt: number }   // id null = built-in
  export interface Habit { id: string; name: string; days: number[]; checkins: Record<DateStr, true>; createdAt: number; deletedAt: number | null }
  export interface Goal { id: string; name: string; target: number; current: number; unit: string; createdAt: number; deletedAt: number | null }
  export function djb2(s: string): number
  export function quoteOfDay(date: DateStr, userQuotes: Quote[]): Quote
  export function isScheduled(h: Habit, date: DateStr): boolean
  export function streak(h: Habit, today: DateStr): number
  export function goalProgress(g: Goal): number
  // repos (all writes through ctx.run, stamp, merge)
  export function createHabit(ctx, input: { name: string; days: number[] }): string
  export function updateHabit(ctx, id, patch: { name?: string; days?: number[] }): void
  export function setCheckin(ctx, id, date: DateStr, checked: boolean): void
  export function trashHabit(ctx, id): void;  export function restoreHabit(ctx, id): void
  export function createGoal(ctx, input: { name: string; target: number; unit: string }): string
  export function updateGoal(ctx, id, patch: { name?: string; target?: number; unit?: string; current?: number }): void
  export function addToGoal(ctx, id, amount: number): void            // increment(amount)
  export function trashGoal(ctx, id): void;   export function restoreGoal(ctx, id): void
  export function createQuote(ctx, input: { text: string; author: string }): string
  export function trashQuote(ctx, id): void;  export function restoreQuote(ctx, id): void
  // motivationStore.ts: one store, three collection syncs
  export const useMotivationStore: { habits: Habit[]; goals: Goal[]; quotes: Quote[]; loaded: boolean; start(uid: string): () => void; ctx(): RepoCtx }
  ```

- [ ] **Step 1: Write the failing tests**
  - `djb2('2026-12-16')` equals a fixed value computed by the reference algorithm in the test. `quoteOfDay` is stable for one date, and with 0 user quotes it picks from the built-ins only. `builtinQuotes.length >= 60`, each with non-empty text and author.
  - `streak` (Review Focus 3), habit on Mon/Wed/Fri:
    - Checked on the last 3 scheduled days, today a Friday that is checked → `3`.
    - Same but today a Saturday → `3`.
    - Today a scheduled Friday still unchecked, with the previous Mon/Wed checked → `2`.
    - An unchecked scheduled Wednesday in between → stops at it.
    - `createdAt` yesterday with nothing checked → `0`.
  - `isScheduled` uses the local weekday of the date string.
  - `goalProgress` caps at 1.
  - Emulator: `setCheckin` on device A (Monday) and device B (Tuesday), both offline, then both reconnect → both check-ins present. `addToGoal(+2)` on A and `(+3)` on B offline → `current` grows by 5. `trashHabit` sets `deletedAt`, `restoreHabit` clears it.
- [ ] **Step 2:** `npm test && npm run test:emu`. Expected: FAIL.
- [ ] **Step 3:** Implement. The weekday of a `DateStr` comes from `new Date(y, m - 1, d).getDay()`.
- [ ] **Step 4:** `npm test && npm run test:emu`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: motivation model, repos and stores`.

### Task 4: Motivation page and Trash section

**Files:**
- Create: `src/motivation/MotivationView.tsx`, `src/motivation/HabitList.tsx`, `src/motivation/GoalList.tsx`, `src/motivation/QuoteCard.tsx`
- Modify: `src/layout/AppShell.tsx` (route `/motivation`, nav entries), `src/notes/TrashView.tsx` (section `Habits, goals and quotes`)
- Test: `tests/unit/MotivationView.test.tsx`, `tests/unit/TrashView.test.tsx` (extend or create)

**Interfaces:**
- Consumes: Task 3. `HabitList({ date, onlyScheduled })`, `GoalList({ compact })` and `QuoteCard({ date })` are reused by Today (Task 5).
- `MotivationView` sections:
  - `Quote of the day` (`QuoteCard`).
  - `Your quotes`, with an `Add quote` form (text, author) and a list with delete.
  - `Goals`, with `Add goal` (name, target, unit) and per goal a progress bar, `current / target unit`, `−1`, `+1`, an amount input with `Add`, tap the number to edit it, and delete.
  - `Habits`, with `Add habit` (name, seven day toggles `S M T W T F S`, default all on, at least one) and per habit a check box for today (only when scheduled; otherwise the label `Not today`), `N day streak`, edit name and days, and delete.
- Deletes use the R5 inline confirm.

- [ ] **Step 1: Write the failing tests:** adding a habit with only Mon and Wed calls `createHabit` with `days: [1, 3]`. Checking today calls `setCheckin(ctx, id, today, true)`. The streak label reads `2 day streak` for a seeded habit. `+1` calls `addToGoal(ctx, id, 1)`, and amount `5` + `Add` calls it with `5`. `Delete?` → `Delete` calls `trashGoal`. The Trash section lists a trashed habit, and Restore calls `restoreHabit`. Built-in quotes show no delete control.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: motivation page`.

### Task 5: Today page, navigation and the Phase 4 check

**Files:**
- Create: `src/today/TodayView.tsx`, `src/today/QuickNote.tsx`
- Modify: `src/layout/AppShell.tsx` (`/today`, `/` → `/today`, sidebar order and phone bar per Global Constraints), `src/tasks/TasksView.tsx` or `src/tasks/taskModel.ts` only if needed to reuse the Today task list
- Test: `tests/unit/TodayView.test.tsx`, `tests/unit/AppShell.test.tsx` (extend), `tests/e2e/phase4.spec.ts`

**Interfaces:**
- Consumes: `WaterControl`, `MoodPicker` (Task 2); `HabitList`, `GoalList`, `QuoteCard` (Task 4); `bucket(tasks, today).today` and `TaskRow` (Phase 2); `createPage` (`src/notes/pagesRepo.ts`) and `usePagesStore` for R4.
- `TodayView` per R6. Section headings link to `/tasks`, `/health` and `/motivation`.
- `QuickNote`: an input labelled `Quick note`. Enter with non-empty text runs R4 and shows `Added to Quick notes` for 3 s.

- [ ] **Step 1: Write the failing tests**
  - `TodayView`: renders the date heading for a fixed clock (`Wednesday, Dec 16`), the quote, today's open task with `Start`, and only the habits scheduled today (Review Focus 3).
  - Crossing midnight with fake timers moves the heading to the next day (Review Focus 2).
  - Quick note `Call Ana` + Enter with no `Quick notes` page calls `createPage` twice: first the root `Quick notes`, then a child titled `Call Ana`. With an existing live root `Quick notes`, it is called once with that page as the parent.
  - `AppShell`: `/` lands on `Today`; the sidebar order matches Global Constraints; the phone More lists Focus, Health, Motivation, Trash and Settings.
  - e2e `phase4.spec.ts` (Review Focus 5, the Phase 4 check): sign in and go offline. On Today, add water 3 times, set mood `Good`, check a habit created earlier in the test, add `+1` to a goal, and add a quick note. On Health, set sleep 23:30–07:00 and add exercise `Walk` 30. Reload while offline: every value is still shown and the label reads `Offline, changes saved on this device`. Go online: the label reaches `Synced`.
- [ ] **Step 2:** `npm test` and `npm run test:e2e`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run test:emu && npm run test:e2e && npm run build`. Expected: PASS.
- [ ] **Step 5:** Bump `package.json` `version` to `0.3.0`, run `npm run dist:linux`, and commit `feat: today page and phase 4 check`.
