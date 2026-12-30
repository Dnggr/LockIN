# Icon strip layout, themes and one-click updates

Approved 2026-12-30. Built in this order; each part works without the next.

## Why
The sidebar holds everything at once and is crowded, and the File/Edit/View/Window bar wastes space. Updating means
finding a download by hand.

## 1. Layout (768 px and wider)
- Icon strip on the left: Search, Today, Notes, Journal, Tasks, Calendar, the pages that were under them, then Update
  and Settings at the bottom, with the sync state. Each icon has its name as a tooltip and an accessible label.
- List panel beside it: the notes tree, only on Notes and Journal pages. It can be hidden; the device remembers that.
  Every other page gets the full width.
- Desktop app: a slim top bar in the app's own colors with the system's window buttons. The menu bar is gone; its
  keyboard shortcuts (copy, paste, undo, zoom, reload, full screen, close, quit) still work.
- Phones keep the bottom bar. Browsers get the strip and panel, not the top bar.

## 2. Themes
- Dark, Light and System stay. New: Midnight (pure black), Nord, Forest, Rose (dark) and Sepia (light).
- Picked from color previews in Settings. Stored per device, as the theme is today. Text keeps WCAG AA contrast.
- The palette's dark/light toggle keeps working from any theme.

## 3. Updates
- An Update button in the strip and in Settings; on phones, under More. LockIN contacts no server until it is pressed.
- One press: check, download with progress, verify the SHA-256 that GitHub publishes for the file, save open notes, install.
- Windows: the installer runs silently and LockIN opens again. Linux (.deb): the system asks for the password, then
  LockIN opens again. Android: the system's own Install prompt, and once the permission to install apps.
- Where it cannot install (AppImage, browser, no password dialog) it says so and links to the download.
- A failure leaves the installed version working and offers another try. A file that fails the check is deleted.

## Limits
- The version that adds the button is installed by hand. Later ones must be published with the Release workflow.
- Windows files are not code-signed: the SHA-256 guards the download, not a compromised GitHub account.
- Android accepts only updates signed with the same key.

## Approaches
- Themes: **remap the neutral and blue color variables per theme** (chosen: hundreds of existing classes follow at
  once), or rewrite every class to named tokens (large diff, same look).
- Updates: **own small updater over GitHub releases** (chosen: one flow for three systems, no new dependency, asks
  nothing until pressed), or electron-updater (desktop only, and Android would still need its own).
- Layout: **strip plus a panel only for notes** (chosen by the user), or a panel on every page.

## Not included
Automatic background checks, custom theme editor, syncing the theme, updating without the Android prompt.
