# Phase 7: Features and Effects (Linux 1.1.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** fix the bugs found in the second hands-on pass. Add subtle effects with a Settings switch. Build the eight features Joshua picked:
- smart quick-add
- command palette
- keyboard shortcuts sheet
- stats dashboard
- note links and pins
- daily journal
- focus sounds
- global quick capture

Then ship 1.1.0.

**Architecture:** Each feature lives in the folder of the area it serves. New folders are `src/stats/`, `src/journal/` and `src/capture/`. Shared motion styles go in `src/index.css`, driven by a `data-motion` attribute on `<html>`.

**Tech Stack:** React 19, zustand, Tailwind 4 (custom `hoverable` variant), TipTap 3, Firebase JS SDK 13, Electron 45, Vitest, Playwright. New dependency: `chrono-node`, for date parsing in Task 3. Charts are hand-built SVG; no chart library.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md`, plus Joshua's answers of 2026-12-16:
- Features: all eight listed above.
- Effects: "Subtle and fast".
- A Settings switch: "Animations: On / Reduced / Off", default On, or Reduced when the OS prefers reduced motion.

## Global Constraints

- **Builder rules still apply:**
  - Never await a Firestore write in a UI path.
  - Every write goes through `ctx.run`.
  - No transactions.
  - Every write carries `updatedAt` and `syncedAt` (`stamp()`).
  - Soft delete only, through `deletedAt`.
  - Empty states wait for `loaded && (serverSynced || !isOnline())`.
- **`firestore.rules` must not change.** New fields on existing documents are fine, because the rules allow any shape.
- **Dark (default) and light must both look right.** Check both, and the 390 px phone width, by screenshot. `tests/tour/editor.spec.ts` shows how to take screenshots against the emulators.
- **Never** use `git add -A`, `git add .` or `git add -f`. Never add `.superpowers/` or `tour-shots/`. An untracked `android/` folder exists.
- **Node:** prefix every command with `source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && `.
- **Before each commit:** run `npm test`, `npm run test:e2e` and `npm run build`. Also run `npm run test:emu` whenever a repo changes.
- **Motion rules:**
  - Durations are 120–200 ms, with ease-out curves.
  - Animate only `opacity` and `transform`. The one exception is progress-bar `width`.
  - Under `data-motion="reduced"`, keep only opacity fades of 120 ms or less.
  - Under `data-motion="off"`, nothing animates.
  - Never delay input or navigation.
- **Copy is plain and short.** Exact strings are given in each task.

## Review Focus

- A login revoked on the server must never leave the app saying `Synced`.
- Typing in any input, textarea or the editor must never trigger a single-key shortcut (`?`, `g …`).
- Smart quick-add must never silently move words out of a title when nothing was parsed. A parsed date the user removes must leave the title exactly as typed.
- `[[` links must survive export to Markdown and version history.
- The global capture window must not steal focus from the main window when it is hidden, and must keep working when LockIN is in the tray.

---

### Task 1: Bugs from the second hands-on pass

**Files:** `src/auth/` (auth state listener), `src/sync/` (status badge), `src/templates/EmailDrafts.tsx`, `src/calendar/` (day cell + button), `src/focus/FocusView.tsx`. Tests go beside each.

1. **Revoked login.** When the Firebase user's token refresh fails permanently (`auth/user-token-expired`, `auth/user-disabled`, `auth/invalid-refresh-token`, `auth/user-not-found`), or `onIdTokenChanged` delivers null while the app thinks a user is signed in:
   - Call the existing `signOutAndClear` path.
   - Show this on the login screen: `You were signed out. Log in again to keep syncing.`
   - The sync badge must not say `Synced` while auth is failing. Show `Offline` until sign-out completes.
   - Test with a fake auth module.
2. **Email draft preview.** Use the app's normal sans font, not monospace.
3. **Calendar day `+` buttons.** In dark mode, raise their contrast to the muted-text level (`text-neutral-500`, hover `text-neutral-200`).
4. **Focus page controls.** While a timer runs, the Focus page shows `Pause`/`Resume`, `+10 min` and `Stop` beside the big clock, wired to the same actions as the top focus bar. The disabled `Timer running` button goes away.

Commit: `fix: sign out on revoked login, email preview font, calendar add contrast, focus page controls`.

---

### Task 2: Effects foundation and Settings switch

**Files:**
- Create: `src/ui/motion.ts`
- Modify: `src/layout/theme.ts` (or a sibling that applies `data-motion`), `src/layout/SettingsView.tsx`, `src/index.css`, `src/layout/AppShell.tsx`, `src/tasks/TaskRow.tsx`, the progress bars (Today goals and OJT, OJT log, Motivation goals), `src/notes/SearchDialog.tsx`, the task editor panel, and the PageTree menu.

1. **Motion setting.**
   - `motion.ts` exports `type Motion = 'on' | 'reduced' | 'off'`, `getMotion()` and `setMotion(m)`. Storage is localStorage `lockin.motion` (device-local, like the theme).
   - The default is `'reduced'` when `matchMedia('(prefers-reduced-motion: reduce)')` matches, otherwise `'on'`.
   - `applyMotion` sets `document.documentElement.dataset.motion`. It runs before first paint, beside `initTheme`.
   - Settings gets an `Animations` select with the options `On`, `Reduced` and `Off`, placed under Theme.
2. **Effects**, all CSS, each keyed off `[data-motion]`:
   - **Route change:** the main pane content fades in, opacity 0→1 with translateY 4px→0, 160 ms. Use a keyed wrapper on `location.pathname`.
   - **Panels:** the task editor slides in from the right (translateX 16px→0 plus fade, 180 ms). The search/command dialog scales 0.98→1 and fades (140 ms), and its backdrop fades. The PageTree context menu fades and scales (120 ms).
   - **Buttons:** an `active:scale-[0.97]` press effect on buttons app-wide. Add it through a base-layer rule for `button:not(:disabled):active` under `[data-motion="on"]`.
   - **Progress bars:** a `transition: width 300ms ease-out` on every progress-bar fill.
   - **Task completion:** ticking a task checkbox plays a 180 ms "pop" (scale 1→1.15→1) on the checkbox, and the row's title strike-through fades in. This must not delay the move to Done.
   - **Water counter:** the number briefly scales up (1→1.12→1, 160 ms) when it changes.
   - **Toasts and notices** such as `Added to Quick notes` and `Saved to Weekly reviews` fade in.
3. **Tests:**
   - `motion.ts`: the default, the reduced-motion default, persistence, and the dataset value.
   - Settings: changing the select updates `data-motion`.
   - The CSS is checked visually.

Commit: `feat: subtle animations with an On/Reduced/Off switch`.

---

### Task 3: Smart quick-add

**Files:**
- Create: `src/tasks/quickParse.ts`
- Modify: `src/tasks/TasksView.tsx` (Add a task)
- Test: `tests/unit/quickParse.test.ts`, plus the TasksView tests.

1. **The parser.** `quickParse(text: string, now: Date): { title: string; date: DateStr | null; time: string | null /* 'HH:MM' */; matched: string | null }`.
   - Use chrono-node (`chrono.en.casual`, with `forwardDate: true`) and take the last date mention only.
   - `title` is the text with the matched span removed, and a trailing "at"/"on"/"by" trimmed.
   - **No match:** the title is returned unchanged and every other field is null.
   - **Tests, with now = Wed 2026-12-16 10:00:**

     | Input | Title | Date | Time |
     |---|---|---|---|
     | `Pay rent friday` | `Pay rent` | `2026-12-18` | null |
     | `Email Sam tomorrow 3pm` | `Email Sam` | `2026-12-17` | `15:00` |
     | `Call mom at 9` | `Call mom` | `2026-12-17` | `09:00` (9:00 today has passed at 10:00, so forwardDate gives tomorrow) |
     | `Buy milk` | unchanged | null | null |
     | `Submit DTR dec 20` | `Submit DTR` | `2026-12-20` | null |
     | `Read 2 chapters` | unchanged (no date) | null | null |
     | `Meeting next monday 14:30` | `Meeting` | `2026-12-21` | `14:30` |

   - Plain numbers like `2 chapters` must not parse as dates. Add a guard: reject matches with no date and no time words. Chrono already handles most cases; test it.
2. **Add a task UI.**
   - As you type, when a date is found, show a chip under the input with `aria-label="Detected date"`.
     - Text: `Fri, Dec 18`, plus ` · 3:00 PM` if there is a time, plus ` · 30 min`.
     - The chip has a remove button `×` labelled `Ignore date`.
   - On Enter:
     - Create the task with the parsed title.
     - Set `targetDate` to the parsed date, and `estimateMin` to 30. Dated tasks need an estimate; Ruling P7-1 sets the default.
     - If there is a time, also set `reminderAt` (that day at that time, local).
     - Show the existing `Added to …` notice for the right tab.
   - If the chip was dismissed, add the task exactly as typed, with no date.
   - Tests cover all of this.

Commit: `feat: smart quick-add picks up dates and times`.

---

### Task 4: Command palette and keyboard shortcuts

**Files:**
- Modify: `src/notes/SearchDialog.tsx` (it becomes the palette; keep its tests passing), `src/layout/AppShell.tsx`.
- Create: `src/ui/shortcuts.ts`, `src/ui/ShortcutsSheet.tsx`.

1. **Palette (Ctrl+K).**
   - The results show an `Actions` group above `Notes`, filtered by the query (case-insensitive substring of the label).
   - Actions:
     - `New note`
     - `New task` (focuses Add a task on /tasks)
     - `Start focus`
     - `Open today's journal` (Task 7; omit until then, or add then)
     - `Go to Today`, `Go to Tasks`, `Go to Calendar`, `Go to Focus`, `Go to Health`, `Go to Stats` (Task 5), `Go to Settings`
     - `Add a glass of water`
     - `Toggle theme`
     - `Show keyboard shortcuts`
   - With an empty query, show the actions only. Arrow keys move through both groups, and Enter runs the selected item.
   - The placeholder becomes `Search notes or type a command`.
   - Update the existing search tests for the new placeholder and groups.
2. **Shortcuts.**
   - `?` opens a `Keyboard shortcuts` dialog listing every shortcut.
   - `g` then one of `t`, `n`, `k`, `c`, `f`, `h`, `s` (within 1 s) goes to Today, Notes, Tasks, Calendar, Focus, Health or Settings.
   - `n` makes a new note.
   - Single-key shortcuts are ignored when focus is in an input, textarea, select or contenteditable, when any modifier is held, and when a dialog is open.
   - `Ctrl+K` keeps working everywhere.
   - `shortcuts.ts` exports the list, which the sheet renders, so the two can never drift apart.
   - Unit tests cover the typing guard and the `g` sequence timeout.

Commit: `feat: command palette and keyboard shortcuts`.

---

### Task 5: Stats dashboard

**Files:**
- Create: `src/stats/StatsView.tsx`, `src/stats/statsModel.ts`, `src/stats/charts/*.tsx`
- Add a route `/stats` and a `Stats` nav item. On desktop it goes after Weekly review; on the phone it goes in More.

Before writing any chart, read the dataviz skill at `/tmp/claude-1000/bundled-skills/2.1.347/65b2d7af2cdc852fc67156c8ec9fca2c/dataviz/SKILL.md` and its `references/` files. Follow its procedure, run its palette validator, and check the anti-patterns list.

- **Range filter:** one row at the top, `7 days` / `30 days` / `90 days`. The default is 30 days.
- **Stat tiles** (hero numbers):
  - Focus time in the range
  - Tasks done in the range
  - OJT hours, as `<total> / <target> h`
  - Average sleep
- **Charts:**
  - Focus minutes per day (bars).
  - Tasks done per day (bars).
  - OJT hours, cumulative, with a target reference line (line chart).
  - Sleep hours per night (line).
  - Mood per day (dots on a 1–5 scale, with labels Awful…Great).
  - A habit heatmap: one row per habit, last 12 weeks, sequential single hue. A day off-schedule is blank; scheduled and not done is the lightest step.
- **Every chart has:**
  - a hover tooltip
  - a `Show table` toggle that renders the same data as a table
  - recessive axes
  - dark and light selected palettes
  - one series per chart, so no legend
- **Empty states:** `No data yet` per chart.
- **`statsModel.ts`:** pure functions over the stores' data, unit tested with fixed dates.

Commit: `feat: stats dashboard`.

---

### Task 6: Note links and pins

**Files:** `src/notes/NoteEditor.tsx`, a new `src/notes/noteLink.ts` (TipTap node or mark plus suggestion), `src/notes/NoteView.tsx` (backlinks), `src/notes/pagesRepo.ts` and `pageModel.ts` (the `pinned` field), `src/notes/PageTree.tsx`, `src/account/markdown.ts`.

1. **`[[` links.**
   - Typing `[[` opens a suggestion list of notes, filtered as you type: title match first, max 8, `Enter`/click to pick, `Esc` to cancel.
   - Picking inserts an inline `noteLink` node `{ pageId }`. It renders the target's current title, or `Untitled`, and `Missing note` if the note was deleted.
   - Clicking it navigates to `/page/<id>`.
   - Markdown export writes `[[Title]]`.
   - Search plain text includes the link title.
2. **Backlinks.** At the bottom of a note, show `Linked from` with links to every live note whose content contains a noteLink to this page. Compute it from the pages store, memoised. Hide the section when empty.
3. **Pins.**
   - Pages get `pinned: boolean`, default false, written with `stamp()` and read with a false default.
   - The PageTree menu gets `Pin to top` / `Unpin`.
   - A `Pinned` section above NOTES lists pinned live pages, flat, with no drag.
   - Unit and emu tests.

Commit: `feat: note links, backlinks and pinned notes`.

---

### Task 7: Daily journal

**Files:** create `src/journal/journal.ts` and `src/journal/useOpenJournal.ts`. Modify the sidebar (a `Journal` item under Today), the phone More menu, the palette action, and Settings.

1. **`openJournal(today)`.**
   - Finds the note titled `Journal — <Wed, Dec 16, 2026>` under the live root `Journal`, using the same exact-title approach as the weekly review, tolerant of duplicate roots.
   - If it doesn't exist, creates it (and the root if missing) and navigates to it.
2. **Settings.** A `Journal template` select with `Blank` plus the built-in and own note templates. The new journal note gets that template's content. The setting is stored in prefs (synced). Unit tests.
3. The palette action `Open today's journal` and the shortcut `g j`.

Commit: `feat: daily journal`.

---

### Task 8: Focus sounds

**Files:** create `src/focus/sounds.ts`. Modify `src/focus/FocusView.tsx` and the focus bar.

1. **Sounds.**
   - Generate everything with the Web Audio API; no audio files.
   - `White noise`, `Brown noise` and `Rain` (filtered noise plus soft random droplets), plus `Off`.
   - Add a volume slider.
   - The choice and volume are stored in localStorage `lockin.focus.sound` (device-local).
   - The sound plays only while a focus timer runs, not during breaks. It fades in and out over 400 ms, and pauses with the timer.
2. **Chime.** A soft two-note chime (sine, about 880 Hz then 1320 Hz, short decay) plays when a focus or break period ends, if `Chime` is on. The default is on.
3. **Controls:**
   - On the Focus page: a `Sound` select, a `Volume` slider and a `Chime` checkbox.
   - In the focus bar: a small speaker button that mutes and unmutes.
   - Unit tests with a fake AudioContext.

Commit: `feat: focus sounds and end chime`.

---

### Task 9: Global quick capture (desktop)

**Files:** `electron/main.ts`, `electron/preload.ts`, a new `src/capture/CaptureView.tsx` (route `/capture`, rendered without the app shell), `src/layout/DesktopSettings.tsx`.

1. **Shortcut.**
   - Register the global shortcut `Ctrl+Alt+Space` with `globalShortcut` after app ready, and unregister it on quit.
   - Add `app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')` so it works under GNOME Wayland. Ruling P7-2: if registration fails, Settings shows `Quick capture shortcut is not available on this desktop.`
   - Settings → Desktop gets a `Quick capture shortcut` on/off switch, default on, stored in desktop-settings.json.
2. **Window.**
   - The shortcut toggles a small frameless, always-on-top window, 520×120, centred on the active screen. It loads `app://lockin/index.html#/capture` with the same preload and session, so it is already signed in.
   - It contains an input with placeholder `Capture a note — start with "t " for a task`.
3. **Saving.**
   - Enter saves, using the same code paths as Quick note: a note under `Quick notes`.
   - For `t …`, it adds a task through smart quick-add parsing.
   - After saving, it shows `Saved` for 600 ms, then hides.
   - Esc or blur hides the window.
4. **Lifecycle.**
   - The window is created lazily, kept hidden, and never shown in the taskbar.
   - It works while the main window is hidden in the tray.
   - The main window's flushes and quitting must still work.
5. **Tests:** unit-test CaptureView (note vs task). Electron behaviour is checked by hand in the packaged app by Joshua; add a `check:export`-style Playwright `_electron` smoke test if feasible. Report what was verified.

Commit: `feat: global quick capture window`.

---

### Task 10: Release 1.1.0

The controller handles this:
- Version 1.1.0 and SETUP.md updates, covering the features, shortcuts and quick capture.
- `dist:linux`, `check:linux`, `check:export` and the tour.
- A hands-on pass of every new feature: screenshots in dark, light and phone.

Commit: `chore: release 1.1.0`.
