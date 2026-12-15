# LockIN

Notes, tasks, calendar, health and motivation in one app that works offline.
You can write with no internet; changes upload by themselves when the connection
comes back and appear on your other devices.

> **Status: Phase 2 done.** Login, nested notes, autosave, sync status, Trash and
> Settings (Phase 1), plus tasks and a calendar (Phase 2), work in a web browser
> and in the **Linux desktop app** (`.deb` and `.AppImage`, built with
> `npm run dist:linux`; see `docs/SETUP.md`). The Android app (`.apk`) and the
> Windows installer are not built yet: Android is still pending, Windows comes
> in Phase 6.

## What it does

- **Notes:** nested pages, autosave, last 10 versions kept, Trash with
  restore (automatic clean-up after 30 days comes in a later update).
- **Tasks:** quick add, priority, deadline and target date, repeat (daily, weekly,
  monthly), and Today / Upcoming / No date / Done lists.
- **Estimates and time limits:** a dated task needs an estimate (15, 25, 45, 60, 90
  minutes or custom). The time limit is pre-filled a bit shorter (75% by default;
  50% or 100% in Settings) and you can edit it.
- **Calendar:** month and week views; drag a task to another day to reschedule it.
- **Make task:** turns a note line into a checkbox linked to a real task. Ticking
  it in the note marks the task done, and the other way round. Press
  `Ctrl+Shift+T` (works in the desktop app; a browser may take that shortcut) or use
  the **Make task** button in the note toolbar, which always works.
- **Offline:** all of it works with no internet and syncs when you are back online.

---

## Two ways to run it

| Mode | Needs an account? | Where your notes live | Use it to |
|---|---|---|---|
| **Demo** (`npm run emulators` + `npm run dev:demo`) | No | A local copy of Firebase on your computer. **Wiped when you stop it.** | Try the app right now |
| **Your Firebase project** (`npm run dev`) | Yes, a free Firebase project | Your Firebase project (synced across devices) | Real daily use |

Start with **Demo**. Setting up your own Firebase project is at the end.

## What you need

- **Git**
- **Node.js 24** (the repo has an `.nvmrc` that says `24`)
- **Java 21 or newer**: only for Demo mode and the tests (the local Firebase runs on Java)

---

## Install and run: Linux (terminal)

```bash
# 1. Node 24 (with nvm; skip if `node -v` already prints v24)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
source ~/.nvm/nvm.sh
nvm install 24

# 2. Java 21 (Ubuntu/Debian; skip if `java -version` prints 21 or newer)
sudo apt install openjdk-21-jre

# 3. Get the code and install
git clone <repo-url> LockIN
cd LockIN
nvm use            # reads .nvmrc -> Node 24
npm install

# 4. Run Demo mode: two terminals, both inside the LockIN folder
npm run emulators  # terminal 1: local Firebase, wait for "All emulators ready"
npm run dev:demo   # terminal 2: the app
```

Open **http://localhost:5173**, choose **Create account**, and use any email and
password (for example `me@example.com` / `secret123`). Nothing is sent anywhere.

Stop with `Ctrl+C` in both terminals.

## Install and run: Windows (cmd)

```bat
:: 1. Tools (winget is built into Windows 10/11). Close and reopen cmd afterwards.
winget install Git.Git
winget install CoreyButler.NVMforWindows
winget install EclipseAdoptium.Temurin.21.JDK

:: 2. Node 24
nvm install 24
nvm use 24

:: 3. Get the code and install
git clone <repo-url> LockIN
cd LockIN
npm install

:: 4. Run Demo mode: two cmd windows, both inside the LockIN folder
npm run emulators
npm run dev:demo
```

Open **http://localhost:5173**, choose **Create account**, and use any email and
password. Stop with `Ctrl+C` in both windows.

> If Windows Firewall asks about Java or Node, **Private networks** is enough.

## Android

**The real Android app will be an `.apk` you install** (built later in Phase 1).
It runs fully offline, works with the app closed for reminders, and uses your
phone's Google account. When it exists, this section will say where to download
it. Until then there is no Android app to install.

### Termux (experimental, untested)

Termux can run LockIN the same way a computer does, and you open it in your
phone's browser. It is a way to try the app on a phone, **not** a replacement
for the APK: it is a browser tab, the local Firebase only runs while Termux is
open, and Demo mode data is wiped when you stop it.

Install Termux from **F-Droid** (the Play Store version is outdated), then:

```bash
pkg update
pkg install git nodejs openjdk-21

git clone <repo-url> LockIN
cd LockIN
node -v            # must be v24 or newer
npm install

npm run emulators  # session 1 (wait for "All emulators ready")
```

Swipe in from the left edge → **New session**, then:

```bash
cd LockIN
npm run dev:demo   # session 2
```

Open **http://localhost:5173** in Chrome on the same phone.

If `npm install` or `npm run emulators` fails on your phone, use a computer for
now; Termux support is best-effort until the APK ships.

---

## Use your own Firebase project (real sync between devices)

1. Create a project at https://console.firebase.google.com (the free Spark plan is enough).
2. **Authentication** → enable **Email/Password** (and **Google** if you want it later).
3. **Firestore Database** → create it in **production mode**.
4. **Project settings → Your apps → Web app** → copy the config values.
5. Copy the env file and fill it in:
   - Linux / Termux: `cp .env.example .env.local`
   - Windows: `copy .env.example .env.local`

   Fill `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
   `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`. Leave `VITE_USE_EMULATOR`
   **empty** (if it says `true`, the app talks to the local Demo Firebase instead).
6. Upload the security rules (each user can only read their own data):
   ```bash
   npx firebase login
   npx firebase use --add          # pick your project
   npx firebase deploy --only firestore:rules
   ```
7. Run it: `npm run dev`, then open http://localhost:5173.

The first login on each device needs internet. After that it works offline.

---

Full setup details (Google desktop login, installers, known limits): [`docs/SETUP.md`](docs/SETUP.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | App, connected to your Firebase project (`.env.local`) |
| `npm run dev:demo` | App, connected to the local Demo Firebase |
| `npm run emulators` | Starts the local Demo Firebase (needs Java) |
| `npm run build` | Production build into `dist/` |
| `npm test` | Unit tests |
| `npm run test:emu` | Data-layer and security-rule tests against the local Firebase (needs Java) |
| `npm run test:e2e` | Offline tests in a real browser (first run: `npx playwright install chromium`; not on Termux) |

## Good to know

- **Sync label** (bottom of the sidebar, or **More** on a phone):
  `Synced` · `Saving` · `Offline, changes saved on this device` · `Sync error` (with **Retry**).
- Uploading needs the app to be open. If it was closed, sync happens the next time it opens.
- Uninstalling or clearing browser/app data **before syncing** deletes the unsynced changes.
- Logging out with unsynced changes warns you first. Logging out clears this device's local copy.
- The local copy is **not encrypted**: anyone who can use this computer account could read it.
- Each note keeps its last 10 versions; viewing them comes in a later update.
