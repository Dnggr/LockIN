# LockIN

LockIN is an offline-first app for notes, tasks, calendar, health and motivation.
Write with no internet; changes sync by themselves when you are back online.

## Download

These links always give the newest version ([what's new](https://github.com/Dnggr/LockIN/releases/latest)). No account is
needed: open LockIN and press **Start**.

| | Download | Size |
|---|---|---|
| **Windows** 10 or newer | [LockIN-Setup.exe](https://github.com/Dnggr/LockIN/releases/latest/download/LockIN-Setup.exe) | 103 MB |
| **Linux** (Ubuntu, Debian, Mint) | [LockIN.deb](https://github.com/Dnggr/LockIN/releases/latest/download/LockIN.deb) | 100 MB |
| **Android** 8.0 or newer | [LockIN.apk](https://github.com/Dnggr/LockIN/releases/latest/download/LockIN.apk) | 2.7 MB |

**Windows:** run the file. It installs for you only, with no admin prompt. It is not code-signed, so Windows may say
"Windows protected your PC": choose **More info**, then **Run anyway**.

**Linux:** `sudo apt install ./LockIN.deb` in the folder you downloaded it to.

**Android:** open the link on your phone and tap the downloaded file. Android asks once whether your browser may
install apps: allow it, go back and tap **Install**.

Every version is installed and used by automatic tests on Windows (Server 2025), a clean Ubuntu 24.04 and an Android 15
emulator, updating from the version before included on Windows. Please report anything odd under Issues.

Your notes stay on the device. To sync them with other devices, open **Settings, Set up sync**: LockIN has no server
of its own, so it walks you through connecting a free Firebase project that belongs to you, and brings your notes
along. To update, press **Update LockIN** (in the icon strip, in Settings, or under More on a phone); your
notes stay. Before 1.7.0, install the newer file over the old one.

**Updating on Android:** open **More**, tap **Update LockIN**, and confirm when Android asks. The first time, it also
asks you to let LockIN install apps: allow it, go back and tap **Update LockIN** again. An APK you built yourself is
signed with your own key, so the button cannot update it: see [Android app](#android-app).

## About

- **Notes:** nested pages, autosave, pictures, tables, links with `[[`, web links, pinned notes, find in note, version
  history, Trash, and search.
- **Tasks:** natural-language quick add (for example `Call mom tomorrow 3pm`), repeats,
  estimates with time limits, and reminders.
- **Calendar:** events and tasks in day, week, month and agenda views. Drag to create, move and resize; repeats,
  reminders, several calendars, quick add ("Lunch with Ana friday 12-1pm"), and .ics files in and out.
- **Focus:** a focus timer with white noise, brown noise, rain and an end chime.
- **Health:** water, mood and sleep, with charts.
- **Habits and goals:** daily habit toggles and a goal list.
- **Stats:** charts for focus minutes, tasks done, sleep, mood and habits.
- **Journal and templates:** a daily journal note, note templates, email drafts, an OJT hours
  log, and a weekly review.
- **Command palette:** `Ctrl+K` searches notes and runs commands; `?` lists the keyboard shortcuts.
- **Quick capture (desktop):** `Ctrl+Alt+Space` opens a small box from anywhere to save a
  note or, starting with `t `, a task.
- **Share to LockIN (Android):** share text, a link or pictures from another app to make a note. Press and hold the
  LockIN icon for New note and New task.
- **Export:** Settings, Your data, Export my data saves everything as JSON plus your notes
  as Markdown.
- **Backups (desktop, no account):** a copy for each of the last 7 days used, on your computer.
- **Import:** restores a LockIN export, or adds Markdown and text files (Obsidian, Notion) as notes, with their pictures.
- **No account needed:** everything can stay on your device. You can add sync later and keep your notes.
- **Your own sync:** your data stays in your own Firebase project and syncs across devices.

## Build from source

Only needed to change LockIN, or to build in your own Firebase project with Google login.

### Try it without an account (demo mode)

Demo mode runs a local copy of Firebase on your computer. Nothing is sent anywhere, and
the data is lost when you stop it.

Needs Git, Node.js 24 and Java 21 or newer.

**Linux (terminal)**

```bash
# Node 24 via nvm (skip if `node -v` prints v24); Java 21 on Ubuntu/Debian
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
source ~/.nvm/nvm.sh && nvm install 24
sudo apt install openjdk-21-jre

git clone https://github.com/Dnggr/LockIN.git LockIN
cd LockIN
nvm use            # reads .nvmrc (Node 24)
npm install

npm run emulators  # terminal 1: wait for "All emulators ready"
npm run dev:demo   # terminal 2: the app
```

**Windows (cmd)**

```bat
:: Tools via winget (reopen cmd afterwards), then Node 24
winget install Git.Git
winget install CoreyButler.NVMforWindows
winget install EclipseAdoptium.Temurin.21.JDK
nvm install 24 && nvm use 24

git clone https://github.com/Dnggr/LockIN.git LockIN
cd LockIN
npm install

:: Two cmd windows, both inside the LockIN folder
npm run emulators
npm run dev:demo
```

Open **http://localhost:5173** and choose **Use without an account**, or **Create account** with any
email and password to try sync.
Stop with `Ctrl+C` in both terminals.

### Use your own Firebase project

For real daily use with sync between devices. The free Spark plan is enough.

1. Create a project at https://console.firebase.google.com.
2. **Authentication:** enable **Email/Password** and **Google**.
3. **Firestore Database:** create it in **production mode**.
4. **Project settings, Your apps:** register a **Web app** and copy its config values.
5. In the repo folder, copy `.env.example` to `.env.local` (Windows: `copy .env.example .env.local`)
   and fill in `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`
   and `VITE_FIREBASE_APP_ID`. Leave `VITE_USE_EMULATOR` empty.
6. Upload the security rules, so each user can only read their own data:
   ```bash
   npx firebase login
   npx firebase use --add          # pick your project
   npx firebase deploy --only firestore:rules
   ```
7. Run `npm run dev` and open http://localhost:5173.

The first login on each device needs internet.

**Desktop builds** with your Firebase project also need a Google **Desktop app** OAuth client (Google Auth Platform,
Clients). Put its values in `.env.local` as `GOOGLE_DESKTOP_CLIENT_ID` and
`GOOGLE_DESKTOP_CLIENT_SECRET`. They are baked into the installers, so keep those private.

### Linux desktop app

With the steps above done, build the installers into `release/`:

```bash
npm run dist:linux
sudo apt install ./release/LockIN-<version>-amd64.deb
```

Or run the AppImage without installing: `chmod +x release/LockIN-<version>-x86_64.AppImage`,
then start it.

### Android app

Needs JDK 21 and the Android SDK (see [`docs/SETUP.md`](docs/SETUP.md), P4).

```bash
npm run android:apk   # release/LockIN-<version>.apk
```

**Updating a phone that runs your own build:** turn on **USB debugging** on the phone (in Developer options), connect
it by USB, unlock it and tap **Allow**. Then, with the same signing key as before:

```bash
git pull && npm install
npm run android:apk
adb install -r release/LockIN-<version>.apk   # -r keeps your notes
```

If Android says the signatures do not match, the APK was signed with another key. Do not uninstall LockIN to get past
that: it deletes every note that is not synced.

### Windows desktop app

```bat
npm run dist:win
```

Run `release/LockIN-Setup-<version>-x64.exe` (copy it to the PC if you built elsewhere). It
installs for the current user, with no admin prompt. The installer is not code-signed, so
SmartScreen may say "Windows protected your PC"; choose **More info, Run anyway**.

---

Full setup details and known limits: [`docs/SETUP.md`](docs/SETUP.md).

## License

[MIT](LICENSE). You may use, change and share LockIN, also commercially, as long as the license text stays with it.
The licenses of the software it is built with are in the app: **Settings, About, Show licenses**.
