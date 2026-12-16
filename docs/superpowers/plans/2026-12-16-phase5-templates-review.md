# Phase 5: Templates and Weekly Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase 5 adds a Templates page and a Weekly review. The Templates page has an OJT hours log, email drafts with fill-in blanks, and note templates (built-in plus any page saved as a template). The Weekly review computes the week's stats on the device and saves the answers as a note.

**Architecture:** New Firestore collections `templates`, `hoursLogs`, `hoursEntries` and a reader for the existing `focusSessions`. Each follows the existing repo, `startCollectionSync` store and pure-model pattern. All maths (OJT hours, estimated finish, weekly stats) lives in pure functions. Notes are written as TipTap JSON strings built by one small helper module, so templates and the weekly review note use the same format the editor reads.

**Tech Stack:** React 19, zustand, react-router (HashRouter), Tailwind, TipTap 3 (StarterKit + TaskList), Firebase JS SDK 13 (Firestore offline cache), Vitest, Playwright, Electron 45.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md` (§3 builder rules, §5.9 Templates, §5.10 Weekly review, §6 data, §7 Phase 5: "OJT total matches a hand calculation")

## Scope

This phase covers spec §5.9 and §5.10. **Check:** the OJT total matches a hand calculation. Joshua tests on Linux after the phase. Search, the version history screen, export and delete account stay in later phases.

## Global Constraints

- Phase 1–4 builder rules apply:
  - Never await a Firestore write in a UI path; every write goes through `ctx.run`; no transactions.
  - Every write carries `updatedAt: Date.now()` and `syncedAt: serverTimestamp()`.
  - Delete means setting `deletedAt`.
  - Dates are local `'YYYY-MM-DD'` strings (`src/tasks/dates.ts`). Use `useToday()` for "today".
  - New collections sync with `startCollectionSync` and are started and stopped in `src/auth/AuthGate.tsx`.
  - Stores expose `loaded` and `serverSynced`. Empty-state copy waits for `loaded && (serverSynced || !isOnline())`.
- **Note content** is TipTap JSON stored as a string (`JSON.stringify` of a `{ type: 'doc', content: [...] }`). The only node types used are `heading` (levels 1–3), `paragraph`, `bulletList`/`listItem` and `taskList`/`taskItem` (attr `checked`), plus text. These are all in the editor's StarterKit + TaskList. The 500,000-byte note limit applies (`contentBytes` in `src/notes/pageModel.ts`).
- **`templates/{id}`**: `{ name (1–100 chars), content: string, createdAt, updatedAt, syncedAt, deletedAt }`.
- **Built-in note templates** (in code, not deletable): `Meeting notes`, `Class notes`, `Project plan`. Each is a short structure of headings, bullets and checkboxes.
- **`hoursLogs/{id}`**: `{ name, targetHours: number > 0, createdAt, updatedAt, syncedAt, deletedAt }`.
- **`hoursEntries/{id}`**: `{ logId, date: DateStr, timeIn: 'HH:MM', timeOut: 'HH:MM', breakMin: integer 0–600, work: string (≤ 2000 chars), createdAt, updatedAt, syncedAt, deletedAt }`. This is a flat collection, not a subcollection (R1).
- **OJT maths:**
  - `entryHours(e) = max(0, ((toMin(timeOut) − toMin(timeIn) + 1440) % 1440 − breakMin) / 60)`. If `timeIn` equals `timeOut`, the span is 0.
  - `total` = the sum over live entries of the log.
  - `remaining = max(0, targetHours − total)`.
  - `avgPerDay = total / (number of distinct dates among live entries)`.
  - Estimated finish: `null` with no entries, `'done'` when `remaining === 0`. Otherwise, starting tomorrow, count `ceil(remaining / avgPerDay)` working days (Monday–Friday) and return the last one.
  - Display hours with two decimals (`7.50 h`). Never round before summing.
- **Email drafts** (built in): `Internship application`, `Follow-up`, `Thank you`, `Excuse letter`. Each has a `subject` and a `body` containing blanks written `[Name]` (square brackets, 1–40 chars, no nested brackets). `blanks(text)` returns the distinct names in order of first appearance. The fill form has one input per blank. The preview replaces filled blanks and leaves empty ones as `[Name]`. **Copy** writes `Subject: …\n\n<body>` with `navigator.clipboard.writeText` and shows `Copied` for 2 s. The text stays editable in a textarea before copying.
- **Weekly review:**
  - **Week** = the 7 days starting on `prefs.weekStart` (0 = Sunday, 1 = Monday) that contain the chosen date. `weekRange(date, weekStart)` returns `{ start, end }`.
  - **Tasks done** = live tasks with `completedAt` inside the week (local dates).
  - **Missed** = live open tasks whose `taskDay` is inside the week and before today.
  - **Focus time** = the sum of `focusSessions.minutes` with `startedAt` inside the week.
  - **Estimate vs actual** = the sums of `estimateMin` and `actualMin` over the week's done tasks that have both.
  - **Health:**
    - Average sleep = the mean of `sleepHours` over days with both times.
    - Water = the average glasses per logged day, shown against the water goal.
    - Average mood = the mean over days with a mood, shown with one decimal and the nearest label.
  - **Streaks** = each live habit's current `streak` on the week's last day, or on today if the week is current.
- **Weekly review copy, exact:** `Weekly review`, `What went well?`, `What didn't?`, `What is the focus next week?`, `Save as note`, `Saved to Weekly reviews`, `Previous week`, `Next week`.
- **Review note:** titled `Weekly review — <Mon D>–<Mon D>` (e.g. `Weekly review — Dec 14–Dec 20`), under a live root page `Weekly reviews` (found by title, else created). Its content is the stats as headings and bullets, then the three questions as headings with the answers as paragraphs.
- **Templates page copy, exact:** `Templates`, `OJT hours log`, `Email drafts`, `Note templates`, `Use`, `Save as template`, `Copy`, `Copied`, `Hours per day`, `Total`, `Remaining`, `Estimated finish`, `Add entry`, `Time in`, `Time out`, `Break (min)`, `What I did`, `Target hours`.
- **Navigation:**
  - Routes: `/templates` and `/review/:date?`.
  - Desktop sidebar order: `Today`, notes tree, `Tasks`, `Calendar`, `Focus`, `Health`, `Motivation`, `Weekly review`, `Templates`, `Trash`, `Settings`.
  - Phone More gains `Weekly review` and `Templates` after Motivation.
- Never `git add -A` or `git add .`, because an untracked `android/` leftover sits in the working tree. Add explicit paths.

## Rulings (designer calls, recorded for Joshua)

- **R1 Flat `hoursEntries`.** Spec §6 sketches entries as a subcollection of `hoursLogs`. A flat collection with `logId` uses one delta-sync cursor instead of one per log. The data and security rules are unchanged in effect (the `users/{uid}/{document=**}` rule covers both).
- **R2 Working days are Monday–Friday** for the estimated finish. Average hours per day uses only the days that have entries.
- **R3 Email drafts are built in only** and are edited in place before copying. There are no saved email templates; **Save as template** is for notes.
- **R4 Save as template** is in each page's **More actions** menu in the tree. It stores the page title as `name` and the current content. **Use** on any note template creates a root page titled with the template name (`Meeting notes`, …), with that content, and opens it.
- **R5 Deleting an own template** uses the Phase 4 inline confirm and goes to the Trash section, renamed `Habits, goals, quotes and templates`. Deleting an OJT log or entry uses the same confirm. Trashed OJT logs and entries do not appear in Trash in this phase.
- **R6 The weekly review opens every Sunday.** On the first app launch of a Sunday on each device, the app navigates to `/review` once. A key in `localStorage`, `lockin.review.autoOpened` = that date, prevents repeats. Logout clears it with the other `lockin.` keys it already clears, or it is harmless if kept. The review can be opened any time from the sidebar. In the review's stats, a "logged day" for water means a day with at least one glass (water > 0).
- **R7 One review note per week.** **Save as note** finds the week's note by exact title under `Weekly reviews` and overwrites its content (`savePage`), or creates it. Two devices saving the same week offline: last write wins on that note. The losing copy is in the note's history only if it was edited in the editor, which is accepted.
- **R7a (final review)** When the week's note already exists under a live `Weekly reviews` root, **Save as note** first shows an inline confirm with the text `Replace the saved review for this week?` and buttons `Replace` / `Cancel`; only `Replace` writes. With no existing note it saves immediately. `findReviewNote(pages, stats)` in `reviewNote.ts` is the shared lookup.
- **R8 Focus sessions get a reader now:** a `focusStore` syncing `focusSessions`. Phase 3 only wrote them.

## Review Focus

1. **OJT hand calculation (the phase check):** for a fixed set of entries, including one crossing midnight and one with a break, the total, remaining and estimated finish match the numbers worked out by hand in the test. This is pinned in Task 2 (unit tests plus e2e).
2. **A week that crosses a month or year end** (Dec 28–Jan 3) and both `weekStart` settings give the right 7 days. This is pinned in Task 4.
3. **The weekly review with an empty week** (no tasks, no health logs) shows zeros or `—`, never `NaN`, and saving still works. This is pinned in Task 4.
4. **Email blanks:**
  - A blank used twice is filled in both places from one input.
  - Text with a lone `[` or `[]` is left as it is.

  This is pinned in Task 3.
5. **A template larger than the note limit:** **Save as template** on a page near 500,000 bytes still saves, and **Use** creates a page within the same limit. A template over the limit is refused with the message `Template is too large.` This is pinned in Task 1.

---

### Task 1: Note content builder, templates data and note templates

**Files:**
- Create: `src/notes/docBuilder.ts`, `src/templates/noteTemplates.ts` (built-ins), `src/templates/templatesRepo.ts`, `src/templates/templatesStore.ts`
- Modify: `src/notes/PageTree.tsx` (More actions → `Save as template`), `src/notes/TrashView.tsx` (section renamed to `Habits, goals, quotes and templates`, lists trashed own templates with Restore), `src/auth/AuthGate.tsx` (start/stop the templates store)
- Test: `tests/unit/docBuilder.test.ts`, `tests/unit/noteTemplates.test.ts`, `tests/emulator/templatesRepo.test.ts`, `tests/unit/PageTree.test.tsx` (extend), `tests/unit/TrashView.test.tsx` (extend)

**Interfaces:**
- Produces:
  ```ts
  // docBuilder.ts — returns TipTap JSON nodes; docString() returns the stored string
  export type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string }
  export function heading(level: 1 | 2 | 3, text: string): Node
  export function paragraph(text?: string): Node                 // empty text → paragraph with no content
  export function bullets(items: string[]): Node
  export function tasks(items: string[]): Node                    // unchecked taskItems
  export function docString(nodes: Node[]): string
  // noteTemplates.ts
  export interface NoteTemplate { id: string | null; name: string; content: string; createdAt: number; deletedAt?: number | null }  // id null = built-in
  export const BUILTIN_NOTE_TEMPLATES: NoteTemplate[]           // Meeting notes, Class notes, Project plan
  // templatesRepo.ts
  export const TEMPLATE_TOO_LARGE = 'Template is too large.'
  export function createTemplate(ctx: RepoCtx, input: { name: string; content: string }): string | typeof TEMPLATE_TOO_LARGE
  export function trashTemplate(ctx: RepoCtx, id: string): void
  export function restoreTemplate(ctx: RepoCtx, id: string): void
  export function useTemplate(ctx: RepoCtx, t: NoteTemplate, rootPages: Page[]): string   // createPage at root end + savePage(content); returns page id
  // templatesStore.ts
  export const useTemplatesStore: { templates: NoteTemplate[]; loaded: boolean; serverSynced: boolean; start(uid: string): () => void; ctx(): RepoCtx }
  ```

- [ ] **Step 1: Write the failing tests**
  - `docString([heading(2,'A'), bullets(['x']), tasks(['y'])])` parses to a doc whose nodes are `heading` (attrs level 2), `bulletList > listItem > paragraph > text 'x'` and `taskList > taskItem (checked false) > paragraph > text 'y'`.
  - The editor accepts it: mounting `NoteEditor` (or a TipTap `Editor` with the same extensions) with each built-in template's content renders its headings and does not throw.
  - `createTemplate` with content over 500,000 bytes returns `TEMPLATE_TOO_LARGE` and writes nothing (Review Focus 5).
  - Emulator: `createTemplate`, then `trashTemplate`, then `restoreTemplate` round-trips. `useTemplate` creates a root page whose `content` equals the template's and whose `title` equals the template name.
  - PageTree: More actions → `Save as template` calls `createTemplate` with the page title and content.
  - Trash: a trashed own template shows under `Habits, goals, quotes and templates`, and Restore calls `restoreTemplate`.
- [ ] **Step 2:** `npm test && npm run test:emu`. Expected: FAIL.
- [ ] **Step 3:** Implement, following `src/motivation/quotesRepo.ts` and `motivationStore.ts`.
- [ ] **Step 4:** `npm test && npm run test:emu && npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: note templates`.

### Task 2: OJT hours log

**Files:**
- Create: `src/templates/ojtModel.ts`, `src/templates/hoursRepo.ts`, `src/templates/hoursStore.ts`, `src/templates/OjtLog.tsx`
- Modify: `src/auth/AuthGate.tsx` (start/stop the hours store)
- Test: `tests/unit/ojtModel.test.ts`, `tests/emulator/hoursRepo.test.ts`, `tests/unit/OjtLog.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  // ojtModel.ts
  export interface HoursLog { id: string; name: string; targetHours: number; createdAt: number; deletedAt: number | null }
  export interface HoursEntry { id: string; logId: string; date: DateStr; timeIn: string; timeOut: string; breakMin: number; work: string; createdAt: number; deletedAt: number | null }
  export function entryHours(e: Pick<HoursEntry, 'timeIn' | 'timeOut' | 'breakMin'>): number
  export function logSummary(log: HoursLog, entries: HoursEntry[], today: DateStr): { total: number; remaining: number; avgPerDay: number | null; finish: DateStr | 'done' | null; perDay: { date: DateStr; hours: number }[] }
  export function addWorkdays(from: DateStr, n: number): DateStr   // n ≥ 1, counts Mon–Fri after `from`
  // hoursRepo.ts
  export function createLog(ctx, input: { name: string; targetHours: number }): string
  export function updateLog(ctx, id, patch: { name?: string; targetHours?: number }): void
  export function trashLog(ctx, id): void
  export function addEntry(ctx, input: Omit<HoursEntry, 'id' | 'createdAt' | 'deletedAt'>): string
  export function updateEntry(ctx, id, patch: Partial<Omit<HoursEntry, 'id' | 'logId' | 'createdAt' | 'deletedAt'>>): void
  export function trashEntry(ctx, id): void
  // hoursStore.ts: two collection syncs (hoursLogs, hoursEntries)
  export const useHoursStore: { logs: HoursLog[]; entries: HoursEntry[]; loaded: boolean; serverSynced: boolean; start(uid: string): () => void; ctx(): RepoCtx }
  ```
- `OjtLog`: when there is no live log, a create form (`name`, `Target hours`, default name `OJT`). Otherwise, for the first live log by `createdAt`:
  - The header has `Total`, `Remaining`, `Estimated finish` (`Done` / a date like `Fri, Mar 6` / `—`) and an editable target.
  - An `Add entry` form has date (default today), `Time in`, `Time out`, `Break (min)` (default 60) and `What I did`.
  - The entries are listed newest first, showing the date, times, break, hours (`7.50 h`) and the work text, with edit and delete.
  - The `Hours per day` list comes from `perDay`.
  - Validation: times are required, the break is 0–600, and the target is above 0.

- [ ] **Step 1: Write the failing tests** (Review Focus 1, hand-worked values):
  - `entryHours({timeIn:'08:00', timeOut:'17:00', breakMin:60})` → `8`; `('22:00','06:30',30)` → `8`; `('09:15','12:00',0)` → `2.75`; `('09:00','09:30',60)` → `0`.
  - With target `486` and entries on Mon Dec 14 2026 (`08:00–17:00`, break 60 → 8), Tue Dec 15 (`08:00–17:30`, break 60 → 8.5) and Tue Dec 15 again (`18:00–19:00`, break 0 → 1), the totals are `total 17.5`, `remaining 468.5`, `avgPerDay 8.75` (17.5 over 2 days) and `ceil(468.5 / 8.75) = 54` working days. With today Wed Dec 16, `addWorkdays('2026-12-16', 54)` is the finish date. Compute the expected date by hand in a comment and assert the literal.
  - `addWorkdays('2026-12-18', 1)` (a Friday) → `'2026-12-21'` (Monday).
  - A trashed entry is excluded. With no entries the finish is `null`; when the total is at least the target, `'done'`.
  - Emulator: `addEntry`, `updateEntry` and `trashEntry` round-trip; `createLog` and `updateLog` too.
  - `OjtLog`: adding the three entries above through the form shows `Total 17.50 h` and `Remaining 468.50 h`.
- [ ] **Step 2:** `npm test && npm run test:emu`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run test:emu && npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: OJT hours log`.

### Task 3: Email drafts and the Templates page

**Files:**
- Create: `src/templates/emailDrafts.ts` (built-ins + `blanks`/`fill`), `src/templates/EmailDrafts.tsx`, `src/templates/TemplatesView.tsx`
- Modify: `src/layout/AppShell.tsx` (route `/templates`, sidebar and More entries at their final positions; leave a slot for `Weekly review`, which Task 4 adds)
- Test: `tests/unit/emailDrafts.test.ts`, `tests/unit/TemplatesView.test.tsx`, `tests/unit/AppShell.test.tsx` (extend)

**Interfaces:**
- Consumes: `OjtLog` (Task 2); `useTemplatesStore`, `BUILTIN_NOTE_TEMPLATES`, `useTemplate`, `trashTemplate` (Task 1); `ConfirmDelete` (`src/motivation/ConfirmDelete.tsx`).
- Produces:
  ```ts
  export interface EmailDraft { name: string; subject: string; body: string }
  export const EMAIL_DRAFTS: EmailDraft[]                         // the four in Global Constraints
  export function blanks(text: string): string[]
  export function fill(text: string, values: Record<string, string>): string   // empty/missing value keeps [Name]
  ```
- `TemplatesView` (`/templates`): sections `OJT hours log` (`OjtLog`), `Email drafts` and `Note templates`.
  - `Email drafts`: pick a draft, fill one input per blank across the subject and body, edit the preview textarea, then `Copy`.
  - `Note templates`: built-ins plus own templates, each with `Use`. Own templates also have delete.
  - `Use` navigates to `/page/<newId>`.

- [ ] **Step 1: Write the failing tests** (Review Focus 4):
  - `blanks('Dear [Name], at [Company]. [Name]')` returns `['Name','Company']`, and `fill` with `{Name:'Ana'}` gives `'Dear Ana, at [Company]. Ana'`. `blanks('a [ b [] c [x')` returns `[]`.
  - Every built-in draft has at least one blank and a non-empty subject.
  - `TemplatesView`: typing in the `Company` input updates the preview. `Copy` calls `navigator.clipboard.writeText` with `Subject: …\n\n…` and shows `Copied`. `Use` on `Meeting notes` calls `useTemplate` and navigates to the new page.
  - `AppShell`: `Templates` appears in the sidebar after `Motivation` and in More.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run build && npm run test:e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: templates page and email drafts`.

### Task 4: Weekly review, the Phase 5 check, and version 0.4.0

**Files:**
- Create: `src/focus/focusStore.ts`, `src/review/reviewModel.ts`, `src/review/ReviewView.tsx`, `src/review/reviewNote.ts`, `src/review/useSundayAutoOpen.ts`
- Modify: `src/auth/AuthGate.tsx` (start/stop `focusStore`), `src/layout/AppShell.tsx` (route `/review/:date?`, `Weekly review` nav before `Templates`, mount `useSundayAutoOpen`)
- Test: `tests/unit/reviewModel.test.ts`, `tests/unit/reviewNote.test.ts`, `tests/unit/ReviewView.test.tsx`, `tests/unit/AppShell.test.tsx` (extend), `tests/e2e/phase5.spec.ts`

**Interfaces:**
- Consumes:
  - `useTasksStore`, `taskDay`;
  - `useHealthStore`, `sleepHours`;
  - `useMotivationStore`, `streak`;
  - `usePrefsStore` (`weekStart`, `waterGoal`);
  - `docBuilder` (Task 1);
  - `createPage`/`savePage`/`usePagesStore`;
  - `MOOD_LABELS`.
- Produces:
  ```ts
  // focusStore.ts
  export interface FocusSession { id: string; taskId: string | null; startedAt: number; endedAt: number; minutes: number }
  export const useFocusStore: { sessions: FocusSession[]; loaded: boolean; serverSynced: boolean; start(uid: string): () => void }
  // reviewModel.ts
  export function weekRange(date: DateStr, weekStart: 0 | 1): { start: DateStr; end: DateStr }
  export interface WeekStats { start: DateStr; end: DateStr; done: number; missed: number; focusMin: number; estimateMin: number; actualMin: number; avgSleep: number | null; avgWater: number | null; waterGoal: number; avgMood: number | null; streaks: { name: string; days: number }[] }
  export function weekStats(input: { date: DateStr; today: DateStr; weekStart: 0 | 1; waterGoal: number; tasks: Task[]; sessions: FocusSession[]; health: HealthDay[]; habits: Habit[] }): WeekStats
  // reviewNote.ts
  export function reviewTitle(start: DateStr, end: DateStr): string          // 'Weekly review — Dec 14–Dec 20'
  export function reviewContent(stats: WeekStats, answers: { well: string; notWell: string; focus: string }): string   // docString
  export function saveReview(ctx: RepoCtx, pages: Page[], stats: WeekStats, answers: { well: string; notWell: string; focus: string }): string   // R7; returns page id
  ```
- `ReviewView` (`/review/:date?`, default today):
  - The header is `Weekly review` with the week range, `Previous week` and `Next week` (Next is disabled for the current week).
  - The stats are shown with `—` for null values.
  - The three questions are textareas.
  - `Save as note` runs `saveReview` and shows `Saved to Weekly reviews` with a link to the note.
  - The answers are a local draft in this phase and are not prefilled from an existing note.
- `useSundayAutoOpen()`: per R6, once per Sunday per device, after the stores have loaded.

- [ ] **Step 1: Write the failing tests**
  - `weekRange` (Review Focus 2):
    - `('2026-12-31', 1)` → `{start:'2026-12-28', end:'2027-01-03'}`.
    - `('2026-12-31', 0)` → `{start:'2026-12-27', end:'2027-01-02'}`.
    - A Sunday with `weekStart` 1 belongs to the week that started the previous Monday.
  - `weekStats` with seeded data gives the expected done and missed counts (a done task outside the week is excluded; an open task on a past day in the week counts as missed, one on a future day does not). It also gives the focus minutes, the estimate and actual sums, average sleep (hand-computed), water and mood.
  - An empty week (Review Focus 3) gives zeros and `null`s, with no `NaN`.
  - `reviewTitle('2026-12-14','2026-12-20')` → `'Weekly review — Dec 14–Dec 20'`.
  - `reviewContent` parses to a doc containing the three question headings and the answers.
  - `saveReview` with an existing `Weekly reviews` root and an existing week note calls `savePage` on that note and creates nothing. With neither, it calls `createPage` twice (the root, then the child) and `savePage` once.
  - `ReviewView`: `Previous week` changes the range. `Save as note` shows `Saved to Weekly reviews`.
  - `useSundayAutoOpen`:
    - On a Sunday with no key, it navigates to `/review` and sets the key.
    - On a Sunday with the key already set to today, it does nothing.
    - On a Monday, it does nothing.
  - e2e `phase5.spec.ts` (the phase check), offline:
    1. Create an OJT log with target `486`.
    2. Add the three entries from Task 2's test.
    3. Check that `Total 17.50 h` and `Remaining 468.50 h` show.
    4. Reload, still offline, and check the same values.
    5. Open `Weekly review` and answer `What went well?`.
    6. `Save as note`.
    7. The note `Weekly review — …` appears in the tree under `Weekly reviews`.
    8. Go online and check the label reaches `Synced`.
- [ ] **Step 2:** `npm test && npm run test:e2e`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run test:emu && npm run test:e2e && npm run build`. Expected: PASS.
- [ ] **Step 5:** Bump `package.json` `version` to `0.4.0`, run `npm run dist:linux` (`release/LockIN-0.4.0-amd64.deb` exists), and commit `feat: weekly review and phase 5 check`.
