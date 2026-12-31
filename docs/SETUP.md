# LockIN setup guide

Everything you set up by hand, in one place. Demo mode (see README) needs none of
this except Node and Java.

## Prerequisites

**P1. Node and Java.** Node 24 (`nvm install 24`, then `nvm use`) and JDK 21 or newer
(the Firebase emulators run on Java).

**P2. A Firebase project.**
1. Create it at https://console.firebase.google.com (free Spark plan).
2. Authentication: enable **Email/Password** and **Google**.
3. Firestore Database: create it in **production mode**.
4. Project settings, Your apps: register a **Web app** and copy its config.
5. Publish `firestore.rules`: paste it in the console Rules editor, or run
   `npx firebase login` then `npx firebase deploy --only firestore:rules`.

**P3. Google Desktop OAuth client** (for Google login in the desktop app).
Google Cloud console, **Google Auth Platform, Clients, Create client, Desktop app**.
Copy the client ID and client secret.

**P4. Android toolchain** (only to build the Android app). JDK 21, and the Android SDK
(Android Studio, or its command-line tools) with platform 37. Set `ANDROID_HOME` to the SDK folder.

For **Google login** in your own build, also add an **Android app** with the package name
`com.lockin.app` in the Firebase console, add your signing key's SHA-1 to it, and save its
`google-services.json` as `android/app/google-services.json` (gitignored). Without it, email login
and use without an account work; the Google button does not.

## Android: build and sign the APK

Android installs only signed APKs, and an update only if it is signed with the **same key** as the
installed app. Create a key once, keep it and its password somewhere safe, and never commit it:

```bash
keytool -genkeypair -keystore lockin-release.jks -alias lockin -keyalg RSA -keysize 4096 -validity 10950
export LOCKIN_KEYSTORE=/full/path/lockin-release.jks LOCKIN_KEYSTORE_PASSWORD=your-password
npm run android:apk      # release/LockIN-<version>.apk
```

The published APK has not been tried on a physical phone yet.

## Publish a new version

The downloads are built **without** `.env.local`, so they hold no Firebase project and no Google keys.

1. Raise the version: `npm version 1.9.3 --no-git-tag-version`. Describe it here under "What's new in 1.9.3": that text
   goes on the release page. Push to `main`.
2. On GitHub: **Actions**, **Release**, **Run workflow**. It builds and checks the three installers, puts them under
   Releases, and then sets `downloads/version.json`, which is what **Update LockIN** in the app reads. Tick
   "Only try it" to build and check without publishing.

It needs two secrets, once (**Settings**, **Secrets and variables**, **Actions**, **New repository secret**):

- `LOCKIN_KEYSTORE_BASE64`: the key file as text, from `base64 -w0 lockin-release.jks`
- `LOCKIN_KEYSTORE_PASSWORD`: its password

It refuses to publish an APK signed with any other key than before, because phones would refuse the update.

## `.env.local`

Copy `.env.example` to `.env.local` in the repo root. It is gitignored: never commit it.

```
VITE_FIREBASE_API_KEY=your-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_APP_ID=1:000000000000:web:0000000000000000
VITE_USE_EMULATOR=
GOOGLE_DESKTOP_CLIENT_ID=000000000000-xxxx.apps.googleusercontent.com
GOOGLE_DESKTOP_CLIENT_SECRET=your-desktop-client-secret
```

| Key | Where it comes from |
|---|---|
| `VITE_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_APP_ID` | P2 step 4: the Web app config |
| `VITE_USE_EMULATOR` | Leave **blank** for your real project. `true` means the local demo Firebase |
| `GOOGLE_DESKTOP_CLIENT_ID`, `GOOGLE_DESKTOP_CLIENT_SECRET` | P3: the Desktop app client |

The two `GOOGLE_DESKTOP_*` keys are only read by the desktop build. They are baked
into `electron/generated/config.ts` (also gitignored), so treat built installers as
private.

## Desktop Google login

Verified 2026-12-15: Firebase accepted the desktop client's Google ID token with no
safelisting. If a different project rejects the audience, add the desktop client ID
under Authentication, Sign-in method, Google, **Safelist client IDs from external
projects**.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Web app against your Firebase project |
| `npm run dev:demo` + `npm run emulators` | Web app against the local demo Firebase (two terminals) |
| `npm run electron:dev` | Desktop app in dev mode (needs the `GOOGLE_DESKTOP_*` keys) |
| `npm test` | Unit tests |
| `npm run test:emu` | Data-layer and rules tests against the emulators |
| `npm run test:e2e` | Offline browser tests (first run: `npx playwright install chromium`) |
| `npm run build` | Type-check and production build into `dist/` |
| `npm run dist:linux` | Linux installers (AppImage and .deb) into `release/` |
| `npm run dist:win` | Windows installer (`LockIN-Setup-<version>-x64.exe`) into `release/`; on Linux it uses Wine, or Docker if Wine is missing |
| `npm run dist:desktop` | Both of the above |
| `npm run android:sync` | Web build, copied into the Android project |
| `npm run android:apk` | The Android release APK into `release/` (signed when the key is set, see above) |
| `npm run check:linux` | Installs the built `.deb` into a fresh Ubuntu 24.04 Docker container under Xvfb, starts it without an account and checks a note is kept (run `dist:linux` first) |
| `npm run check:local` | Runs the packaged Linux app without an account: a note, find, copy, the daily backup, the tray, delete everything (run `dist:linux` first; with no screen, under `xvfb-run -a`) |
| `npm run check:windows` | On a Windows CI machine: installs the published version, writes a note, updates to the new build, checks the note, uninstalls |
| `npm run check:start-size` | Fails if the note editor, or too much else, is back in the code that loads at start |
| `npm run check:capture` | Opens the desktop app, shows the quick capture window, saves a note and a task through it and checks both arrive (a LockIN window shows for a few seconds) |
| `npm run check:export` | Opens the desktop app against the emulators, clicks Settings → Export my data and checks a real zip is saved (a LockIN window shows for a few seconds) |

Bump `version` in `package.json` before each build you install, so the new package
replaces the old one cleanly (`apt` skips a package with the same version).

## Linux: install and update

```bash
sudo apt install ./release/LockIN-1.1.3-amd64.deb
sudo apt remove lockin        # uninstall
```

To update, install the newer `.deb` the same way; `apt` upgrades in place and your notes
stay (they live in your account and the app's local cache). Alternatively, run
`release/LockIN-<version>-x86_64.AppImage` (make it executable first) with no install.

Prefer the `.deb`: it runs with Chromium's sandbox. The AppImage depends on
electron-builder's launcher adding `--no-sandbox` on Ubuntu releases whose AppArmor
restricts user namespaces.

## Your data

Settings → Your data → **Export my data** saves one zip with everything as JSON plus
your notes as Markdown files; it works offline.

**Import** takes that zip (or its `data.json`), or Markdown and text files, alone or in a zip:

- A LockIN export: adds what your account is missing. It never overwrites or deletes: an item you
  still have stays as it is, even if the backup has an older or better copy, and one in Trash stays
  there. What was in Trash when you exported is not restored. Needs internet.
- Markdown or text files: always new notes; works offline. Several files go under one note named
  "Imported" and the date, folders become nesting, and `[[Title]]` becomes a link. Pictures come along when they are in the zip, or chosen together with the notes; pictures on the
  web become links.

**Delete account** removes all your
data from the cloud and this device. It needs a login within the last 5 minutes (log
out and in again if asked) and an internet connection.

## Install on Windows

Copy `release/LockIN-Setup-<version>-x64.exe` to the PC and run it. It installs for the
current user (no admin prompt) and adds Start menu and desktop shortcuts. The first run
shows SmartScreen's "Windows protected your PC": choose **More info → Run anyway**
(the installer is not code-signed). Running a newer installer updates in place; your
notes stay. Uninstall from Settings → Apps.

## What's new in 1.9.3

- **New icon:** the padlock is gone. LockIN is now a white L on black, with a dot locked into its corner, on every device.

## What's new in 1.9.2

- **Account, at the top of Settings:** which account you are in, how it logs in, and whether everything is synced.
  **Change password** (for email logins) and **Log out** are there too. Without an account, it offers **Set up sync**.

## What's new in 1.9.1

- **Fixed: an update could log you out for good.** The installers under Releases have no Firebase project built in.
  Updating to one from a LockIN you built yourself lost the project, and with it the login. LockIN now keeps the
  project on the device. If it already happened: install a LockIN you built yourself once, over it. Nothing is lost.

## What's new in 1.9.0

- **Movement:** the calendar slides to the next days and zooms between views, events grow into place, rows in lists
  glide, the highlight in the strip follows you, and a new theme spreads from where you clicked.
- **Rewards:** a small burst for each task and habit. Confetti for the last task of today, a goal reached, the water
  goal, a whole Pomodoro, and a habit's 7th, 30th and 100th day in a row, which also has a flame.
- **Focus** has a ring that fills as time passes. **Water** has a bar.
- **Sounds when you finish something:** off until you turn them on in Settings.
- Settings, Animations: Reduced keeps only soft fades, Off keeps everything still.

## What's new in 1.8.0

- **Calendar events.** Title, start and end or all day, place, notes, color, repeats and reminders. They sync, back up
  and go to Trash like everything else, and work offline.
- **Day, Week, Month and Agenda.** Day and Week have the hours of the day, a line at the time now, and events at the
  same time side by side.
- **Drag** on empty space to make an event, drag it to move it, pull its lower edge to make it longer. On a phone, press
  and hold first; a tap offers one hour. Every change has Undo.
- **Quick add:** type `Lunch with Ana friday 12-1pm`, `Gym every monday 6pm` or `Exam jan 8 9am at Room 204`.
- **Repeats:** every few days, weeks, months ("third Tuesday" too) or years, for ever, until a day, or a number of
  times. A change or delete asks: this one, this and later ones, or all.
- **Several calendars:** Personal, School and Work to start with. Add, rename, recolor, hide or delete them.
- **Plan tasks:** drag a task onto an hour. Its length is its estimate.
- **Calendar files:** import an .ics file, or the .zip Google Calendar exports; export each calendar as .ics.
- LockIN is not connected to a Google account: changes here do not show there.
- Reminders of events reach 60 days ahead. On a phone, open LockIN at least once in that time.

## What's new in 1.7.0

- **New layout.** Every place is an icon in a strip on the left; point at one for its name. The notes list is beside
  your notes only, and can be hidden, so Tasks, Calendar and the rest have the whole width. On the desktop the
  File/Edit/View bar is gone; its keyboard shortcuts still work.
- **Themes:** Midnight, Nord, Forest, Rose and Sepia, next to Dark, Light and System. Pick one in Settings.
- **Update LockIN:** one button (in the strip, in Settings, and under More on a phone) finds the new version, downloads
  it, checks it and installs it. Windows needs nothing more. Linux asks for your password. Android asks you to confirm,
  and the first time to allow LockIN to install apps. LockIN looks for updates only when you press it. This version
  itself is still installed by hand.

## What's new in 1.6.1

- **Fixed: GNOME asked to add a keyboard shortcut every time LockIN started.** `Ctrl+Alt+Space` is now one of GNOME's
  own custom shortcuts, added once. Change its keys in GNOME Settings, Keyboard. Remove it there, or turn off
  Quick capture shortcut in LockIN, and it stays off. When LockIN is not running, the shortcut starts it.
- **Fixed: on Sundays the Weekly review could open while you were typing.** Now it waits for the next start that day.

## What's new in 1.6.0

- **Tables in notes:** the Table button adds one; in a table it has rows, columns and Delete. Tab goes to the next
  cell, and from the last one to a new row. Imported and exported Markdown tables stay tables. An older LockIN shows
  such a note but does not let you edit it, so update every device.
- **Add a task in one line:** "Gym every monday 7am !high" sets the day, the reminder, the repeat and the priority.
  What it read shows under the box; × keeps your words as typed. The box is on Today too.
- **More ways to repeat a task:** weekdays, certain days (Mon and Wed), every few days, weeks, months or years, and
  yearly. In the box: "every weekday", "every mon and wed", "every 2 weeks", "every other day", "every month on the 5th".
  An older LockIN shows such a task as not repeating, so update every device.
- **Subtasks:** the steps of a task, with a tick each. Paste a list to add one per line. Lists show how many are done,
  and open to tick them. Drag the dots to move one, or press Space on them and use the arrow keys. A repeating task comes back with its subtasks not done. An older LockIN does not show them.
- **A task's day in one tap:** Today, Tomorrow or Next Monday, under Target date.
- **Phone:** the week in Calendar fits the screen, with a bigger + on each day, and a note's title has the whole width.
- **Stats and Weekly review:** no more empty charts and dashes; one line says what fills each one. The review names
  the tasks you did and missed, and compares with the week before.
- **Health** draws a chart only once it has something in it. **Motivation** starts with your habits.
- **Computer:** icons in the sidebar.
- **Keyboard:** t for a new task, Esc closes the open one. The place to press around a task's box is bigger on phones.
- **A repeating task ticked late comes back once.** Before, a daily task left for a week had to be ticked seven times.
- **Tasks are grouped:** Overdue and Today, and a heading per day in Upcoming. One button moves what is overdue to
  today, with Undo. A task that repeats by week, month or year stays, as moving it would move all that follow.
- **Search finds more tasks:** by words in any order, with or without accents, and in a task's notes.
- **Settings, Your data, Find unused pictures:** removes pictures you took out of your notes. It keeps what a note,
  the Trash, a template or the version history still shows, and everything newer than 30 days, and asks first.
- **Fixed: Undo did nothing for the first picture in a new note,** and an empty line was left above it.

## What's new in 1.5.0

- **Android, Share to LockIN:** share text, a link or pictures from another app, and it becomes a new note.
- **Android, shortcuts:** press and hold the LockIN icon for New note and New task.
- **Import keeps pictures:** the ones Markdown notes show come along, from a zip or chosen together with the notes.
  Pictures on the web stay links: LockIN downloads nothing.

## What's new in 1.4.0

- **Pictures in notes:** the picture button, paste, or drop a file on the note. Click one for View and Remove.
  They sync, and exports, daily backups and restores include them. LockIN keeps a smaller copy (at most 1600 pixels),
  without the place and time a photo carries. An older LockIN shows such a note but does not let you edit it, so
  update every device.
- **MIT license,** and the licenses of everything inside the app under Settings, About.
- **Fixed: LockIN could not be built on Windows or macOS.**
- **Android:** on a phone whose system WebView is too old, LockIN says what to update instead of staying blank.
- Every change is now tried on real Windows and on Android 10 and 15 (see `.github/workflows/ci.yml`).

## What's new in 1.3.0

- **Fixed: a note could go back to old text.** Reopening a note right after leaving it, and typing at once, could
  save its old title and text over the new ones. Update every device.
- **Windows and Linux installers** to download, see the README. They need no Firebase or Google keys.
- **Web links in notes** open: click one and choose Open, or Ctrl+click it. The link button adds one.
- **Find in note** (Ctrl+F, or the magnifier above the note).
- **Copy** (Share on Android) gives a note as Markdown text.
- **Desktop, without an account:** a copy of everything for each of the last 7 days used, in the app's own folder.
  Today also reminds you once a month to export.
- **Settings, About:** the version, and Check for updates. LockIN asks GitHub only when you press it.
- The first time closing the window only hides LockIN to the tray, it says so.
- An eighth less code to load at start.

## What's new in 1.2.0

- **Use without an account:** everything stays on the device and nothing is sent. Settings, **Set up sync**
  moves to an account later and offers to bring the notes along.
- **Your own Firebase, set up in the app:** a downloaded LockIN can sync without building it from source.
- **Android APK** to download, see the README.
- The web app opens with no internet and can be installed from the browser.
- Phone: icons in the bottom bar and in More, Undo and Redo above a note, and the page stays clear of the
  notch and the gesture bar.
- The login screen says what to fix when a Firebase project is not set up completely.

- Settings → Your data → **Import** restores a LockIN export or adds Markdown and text files as
  notes. Choosing files on Android has not been tried on a phone.
- The app starts sooner: the note editor and most pages load right after your notes show, and the
  desktop app keeps its compiled code between starts.

## What's new in 1.1.3

Update every device: an older version still moves a monthly task to the 28th, so ticking it on
both can leave two next tasks.

- A monthly task keeps its day: 31 January, 28 February, then 31 March again. Its reminder
  moves with it. (A monthly task that had already slipped to the 28th stays there until you
  change its date once.)
- "Timer running" shows only on the task being timed.
- Each entry in a note's version history says what changed in it.
- A note with an unfinished `[[` in it no longer opens with the link list over the text.
- `npm run dist:win` no longer depends on a command that Windows cannot start directly (not
  yet tried on a Windows PC).
- Android code (not yet tried on a phone): Google login, reminders that fire with the app
  closed, export through the share sheet, the back button, long-press to drag notes, and
  the LockIN icon.

## What's new in 1.1.2

Fixes from a hands-on pass:
- A new note puts the cursor in its title, and the journal in its body, so typing right away
  is never lost or taken as a shortcut.
- Undo: completing or deleting a task and moving a note to Trash show an **Undo** button for
  5 seconds (hover or focus keeps it open).
- Moving a task to another day moves its reminder with it. A reminder in the past is refused.
- Tasks within a day are sorted by time, and calendar chips show the time.
- Quick-add leaves "every monday" and "3 day trip" alone and no longer strips words from titles.
- Weekly review keeps your unsaved answers as a draft on this device.
- Typing in a note right before a reload or crash is kept and restored on the next start (if
  nobody changed the note since; otherwise it goes into the note's version history).
- Keyboard: "Skip to content" link, one Tab stop per note in the sidebar (arrow keys move
  between notes, Shift+F10 opens a note's menu), menus work with arrow keys and Esc.
- Phone: task titles stay readable, Today no longer scrolls sideways, the focus bar's first tap
  works, the calendar opens on Week, and offline shows above the page.
- The Focus page no longer repeats the timer bar's buttons; once time is up the bar offers
  Done, +10 min, Split and Stop.
- Habit days follow "Week starts on"; the quote of the day stays the same all day.
- Windows: logging off or shutting down no longer waits on LockIN in the tray, and your typing
  is saved first.

## What's new in 1.1.1

Polish: the task tick animation no longer jumps and stays on its own tab; "No tasks" shows
when you are offline with none; links in a version-history preview no longer leave the
preview; rain sound stops cleanly while paused; the Stats target label keeps clear of the line.

## What's new in 1.1.0

**Update LockIN on every device (desktop, Windows PC, phone) before you use `[[` note
links.** Version 1.0.2 and older cannot read a note that contains a link, and editing it
there could blank it. 1.1.0 and newer show such notes read-only with "Update LockIN to
edit this note" instead.

- **Smart quick-add:** type `Call mom tomorrow 3pm` in Tasks and the date and time move
  into a chip. Dismiss the chip with × to keep the title exactly as typed. A date with no
  estimate gets 30 min.
- **Command palette:** `Ctrl+K` searches notes and runs commands (new note, start focus,
  add water, toggle theme, go to any page).
- **Keyboard shortcuts:** press `?` for the full list. `n` new note, `g` then a letter to
  jump: `t` Today, `j` journal, `n` Notes, `k` Tasks, `c` Calendar, `f` Focus, `h` Health,
  `a` Stats, `s` Settings. They never fire while you are typing.
- **Stats:** charts for focus minutes, tasks done, OJT hours, sleep, mood and habits.
- **Note links and pins:** type `[[` in a note to link another note; the target lists
  "Linked from". Pin notes to the top of the sidebar.
- **Daily journal:** `g j` opens today's journal note; pick its template in Settings.
- **Focus sounds:** white noise, brown noise or rain during a focus session, plus an end
  chime.
  Browsers need one click or key press before sound can start ("Resume sound").
- **Animations:** Settings → Animations: On, Reduced or Off (Reduced by default when your
  system asks for less motion).
- **Quick capture (desktop):** `Ctrl+Alt+Space` opens a small box from anywhere, even
  when LockIN is in the tray. Type a line and press Enter to save it as a quick note;
  start it with lowercase `t ` to make it a task instead. Esc closes it. Turn it off in
  Settings.

## Reminders and tray

- Closing the window hides LockIN to the tray; it keeps running so reminders and the timer's
  "Time's up." can still notify. To exit, choose **Quit** in the tray icon's menu (unsaved
  typing is saved first). Turn this off in Settings ("Keep LockIN running in the tray when the
  window is closed"); closing then quits.
- On GNOME without the AppIndicator extension the tray icon may not show. Launch LockIN again
  from the app menu to open the window.
- Reminders only fire while LockIN is running (window open or in the tray). One missed while it
  was closed fires at the next launch if it is at most 24 hours late.
- "Start LockIN when I log in" (Settings, off by default) starts it hidden in the tray. On Linux
  it writes `~/.config/autostart/lockin.desktop`; for the AppImage it points at the AppImage
  file, so move the AppImage first, then turn the setting off and on again.
- **Test reminder** in Settings shows a notification right away.

## Known limits

- Without an account the device has the only copy. Uninstalling the app or clearing its data deletes it:
  use Settings, Export my data as a backup.
- Google login works only with the Firebase project the app was built with. With your own project, use
  email and password.
- Android: reminders are set while the app is open, so a change made on another device
  reaches the phone's alarms the next time LockIN opens there. The phone's battery saver can
  still delay or block them.
- The first login on each device needs internet. After that you stay logged in offline.
- Uploading needs the app open. If it was closed, sync happens the next time it opens.
- Uninstalling or clearing app data before syncing deletes the unsynced changes.
- Logging out with unsynced changes warns first; logging out clears this device's copy.
- The local copy is not encrypted.
- Two devices editing the same note: last write wins; each note keeps its last 10 versions.
- A hard kill (crash, power loss) can lose up to the last 2 seconds of typing.
- Note content is limited to 500,000 bytes (warning at 450,000); titles to 1000 characters.
- Windows shows an "unknown publisher" warning: the app is not code-signed.
- Quick capture needs LockIN running and signed in. On GNOME with Wayland it is a custom shortcut in GNOME
  Settings, Keyboard; uninstalling LockIN leaves it there, so turn it off in LockIN first or remove it by hand.
  On other Wayland desktops it uses the desktop's global-shortcuts portal. Settings says "Quick capture shortcut
  is not available on this desktop" when the desktop refuses it.
- The APK is installed by hand, not from the Play Store.
- Installers are large because Electron includes a browser.
