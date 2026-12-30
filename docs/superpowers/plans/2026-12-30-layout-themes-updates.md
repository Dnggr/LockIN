# Icon strip, themes and one-click updates: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An icon-strip layout with an own top bar, five more themes, and an Update button that installs the new version.

**Architecture:** The sidebar stays one landmark (`aria-label="Sidebar"`) holding the strip and the notes panel. Themes
remap Tailwind's neutral, white and blue variables on `html[data-theme]`. The page compares versions; the desktop main
process and an Android plugin each fetch the release, verify its SHA-256 and start the installer.

**Tech Stack:** React 19, Tailwind 4, zustand, Electron, Capacitor 9, no new dependency.

**Spec:** docs/superpowers/specs/2026-12-30-layout-themes-updates-design.md

## Global Constraints
- No server is contacted for updates before the button is pressed.
- Theme and panel choices are stored per device (`lockin.theme`, `lockin.notesPanel`).
- Text contrast at least 4.5:1 in the new themes.
- Phones (under 768 px) keep the bottom bar.
- Version numbers only as `^\d+\.\d+\.\d+$`; the installed file must be newer than the running one.

## Review Focus
- Panel hidden, then /notes opened by shortcut: the list shows anyway, or the page would be empty.
- The hidden panel keeps its folded branches when coming back.
- Update pressed twice: one download.
- Download cut off or altered: deleted, says so, the installed version is untouched.
- Password dialog cancelled (Linux) or install permission refused (Android): says what to do, can be tried again.

### Task 1: Icon strip and notes panel
**Files:** `src/layout/AppShell.tsx`, create `src/layout/IconStrip.tsx`, `src/layout/notesPanel.ts`; `src/sync/SyncBadge.tsx`; tests `AppShell.test.tsx`, `tests/e2e/*`, `tests/tour/*`, `scripts/check-*`.
**Produces:** `useNotesPanel(): { hidden: boolean; setHidden(h: boolean): void }`; `panelShown(pathname: string, hidden: boolean): boolean`; `<SyncBadge compact />`.
- [ ] Tests: strip order; panel shown on /notes, /page/x, /journal and not on /today; hide and show; Review Focus 1 and 2
- [ ] Implement, adapt browser tests (open Notes before using the tree), commit

### Task 2: Top bar (desktop app)
**Files:** create `src/layout/TitleBar.tsx`; `src/App.tsx`, `src/index.css`, `electron/main.ts`, `electron/preload.ts`, `src/platform.ts`.
**Produces:** bridge `setTitleBar(color: string, symbolColor: string): void`; CSS `--titlebar-h`.
- [ ] Test: rendered only with `window.lockin`; main accepts only `#rrggbb`
- [ ] Implement with `titleBarStyle: 'hidden'` and `titleBarOverlay`; check the packaged app; commit

### Task 3: Themes
**Files:** create `src/themes.css`, `src/layout/ThemePicker.tsx`; `src/layout/theme.ts`, `src/index.css`, `src/layout/SettingsView.tsx`; test `themes.test.ts`.
**Produces:** `THEMES: { id: Theme; label: string; dark: boolean | null }[]`.
- [ ] Tests: contrast of every text and background pair; stored and painted; the palette toggle returns to the theme it left
- [ ] Implement, look at every theme, commit

### Task 4: Updates, desktop
**Files:** create `electron/updater.ts`, `src/layout/updateStore.ts`, `src/layout/UpdateCard.tsx`; `updates.ts`, `About.tsx`, strip, More, preload, main.
**Produces:** `installUpdate(version): Promise<UpdateResult>`, `onUpdateProgress(cb)`; `UpdateResult = { kind: 'started' | 'manual' | 'permission' | 'cancelled' } | { kind: 'failed'; message: string }`.
- [ ] Tests: `releaseFile` parsing, digest mismatch deletes the file, size limit, installer arguments per system, store states, double press
- [ ] Implement; try it for real with a renamed build in its own folder; commit

### Task 5: Updates, Android
**Files:** create `UpdaterPlugin.java`; `MainActivity.java`, `AndroidManifest.xml`; `updateStore.ts`.
- [ ] Same result kinds through Capacitor; compile; commit

### Task 6: Version 1.7.0
**Files:** `package.json`, `package-lock.json`, `docs/SETUP.md`, `README.md`.
- [ ] What's new, how to update; full unit run, type check, build, installer
