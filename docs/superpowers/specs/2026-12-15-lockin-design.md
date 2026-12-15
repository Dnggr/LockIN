# Personal Workspace App: Design

Status: APPROVED by Joshua on 2026-12-15.
Date: 2026-12-15
App name: not decided yet (placeholder folder name: `workspace-app`)

Items marked **[call]** were chosen by the designer, not by Joshua. Change any of them.

---

## 1. What this is

A Notion-style app that puts notes, tasks, calendar, health and motivation in one place.
It installs as a real app on Windows, Linux and Android. It works with no internet, and
everything done offline goes to Firebase when the connection returns.

**Success:** open the app with no internet, write notes and finish tasks all day,
reconnect, then see the same data on the other devices without pressing anything.

### Goals
- Same account and data on Windows, Linux and Android
- Every feature usable offline after the first login
- Runs on the free Firebase plan (Spark)

### Not included
- Images, video or file uploads: text only
- Real-time collaboration or page sharing
- Notion-style databases, AI, smartwatch or step-counter sync
- iPhone and macOS

### This fails if
- Text is ever lost because two devices were edited offline
- Any screen is blocked by a spinner just because there is no internet
- It feels like five small apps instead of one

---

## 2. Approaches considered

| Approach | Good | Bad |
|---|---|---|
| **A. React + Electron + Capacitor (recommended)** | One JavaScript codebase. Same Chromium engine on Windows and Linux. | Large desktop installer, more RAM |
| B. React + Tauri 2 | Much smaller installer, less RAM, also targets Android | Needs Rust. Uses a different browser engine on Linux, so more to debug |
| C. Flutter | One toolkit for all three | New language (Dart), no reuse of React, weaker Firebase support on Linux |

**Recommended: A [call].** Offline storage is the most important part of this app, so
having the same engine on both desktop systems matters more than installer size.

### Stack [call]
- React + Vite + TypeScript
- Tailwind CSS
- TipTap for the note editor
- Firebase Authentication and Cloud Firestore
- Electron + electron-builder: Windows `.exe`, Linux `.AppImage` and `.deb`
- Capacitor + Local Notifications plugin: Android `.apk`
- GitHub Actions to build the installers

Linux does not run `.exe` files. The Linux version is an `.AppImage` (double-click to run)
and a `.deb` (installs on Ubuntu).

---

## 3. Offline and sync

### How it works

```
You type -> saved on this device right away -> waits in the upload queue
                                                     |
                                       internet is back, app is open
                                                     v
                                  Firebase -> your other devices
```

1. The app's files are inside the exe/APK, so it opens with no internet.
2. Firestore's persistent local cache is on, so reads and writes hit the device first.
3. Offline changes stay queued even if the app is closed or the device restarts.
4. When the internet is back and the app is open, the queue uploads by itself.

### Sync status (always visible in the sidebar)

| Label | Meaning |
|---|---|
| Synced | Everything is in Firebase |
| Saving | Uploading now |
| Offline, changes saved on this device | Safe here, not in Firebase yet |
| Sync error | Upload was rejected, with a Retry button |

### Limits the user must know
- The **first login on each device needs internet**. After that the user stays logged in offline.
- Uploading needs the app to be open. If it was closed, sync happens the next time it opens.
- Uninstalling or clearing app data before syncing deletes the unsynced changes.
- Logging out with unsynced changes shows a warning: "Not uploaded yet. Stay logged in or discard."

### Same note edited on two devices
Firestore's rule is "last write wins", so one version would silently replace the other.

- Each note is its own document, so different notes never conflict.
- When a note is closed after editing, that device also saves a copy to the note's history.
- The last 10 copies are kept per note **[call]**.
- The note menu has **Version history** to read or restore an older copy.

### Rules for the builder
- Never wait for a Firestore write before updating the screen. Offline, it does not finish.
- Do not use Firestore transactions. They fail offline.
- Set the local cache to unlimited so old notes are not removed from the device.
- Autosave 2 seconds after typing stops, and when the note closes or the app is hidden.
- Use `increment()` for water so glasses added on two devices both count.
- Delete by setting `deletedAt` (Trash), so other devices learn about the deletion.
- After the first full download, fetch only documents where `updatedAt` is newer than the last sync.
- Search runs on the device's own data, never on the server.

---

## 4. Screens

### Desktop

```
+-----------------+--------------------------------------+
| Search  Ctrl+K  |  Tuesday, Dec 15                     |
|                 |  "Daily quote"                       |
| Today           |                                      |
| Notes           |  TASKS              HEALTH           |
|   OJT           |  [ ] Send email     Water  5 / 8  +  |
|   Python        |      25 min  Start  Sleep  7 h       |
| Tasks           |  [x] Fix resume     Mood   Good      |
| Calendar        |                                      |
| Health          |  HABITS             GOAL             |
| Motivation      |  Read  6 days       OJT 120 / 486 h  |
| Weekly review   |                                      |
| Templates       |  Quick note: ______________________  |
| Trash           |                                      |
| ( Synced )      |                                      |
+-----------------+--------------------------------------+
```

### Phone
Bottom bar: **Today, Notes, Tasks, Calendar, More**. Health, Motivation, Weekly review,
Templates and Settings are inside More.

Dark mode is the default, with light and system options **[call]**.

---

## 5. Features

### 5.1 Login
- Google or email/password, plus password reset
- **Desktop Google login opens the normal browser**, then returns to the app. Google blocks
  its login page inside embedded app windows.
- Android uses the phone's own Google account picker

### 5.2 Notes
- Pages inside pages, shown in the sidebar, with drag to reorder
- Headings, bold, lists, checklists, quotes, code blocks, links
- Search across all notes with `Ctrl+K`
- Autosave, Version history, and Trash kept for 30 days
- A note has a 500 KB text limit, with a warning near it **[call]**. Firestore's limit is 1 MiB per document.

### 5.3 Turn a line into a task
- Select a line, then choose **Make task** (`Ctrl+Shift+T`)
- The line becomes a checkbox linked to a real task
- Ticking it in the note or in Tasks updates both
- The task has an **Open note** link

### 5.4 Tasks and calendar
- Fields: title, notes, priority, real deadline, estimate, reminder, repeat (daily/weekly/monthly)
- Views: Today, Upcoming, No date, Done
- Any task with a date appears on the month and week calendar automatically
- Dragging a task to another calendar day changes its date

### 5.5 Parkinson's Law
Work expands to fill the time given to it. So the app gives each task less time, on purpose.

1. **Estimate is required for dated tasks.** "How long should this take?" 15 / 25 / 45 / 60 / 90 min or custom.
2. **The app offers a tighter time limit.** Default is 75% of the estimate. Settings: 50%, 75% or 100% **[call]**.
   Example: 60 min estimate becomes a 45 min limit.
3. **Target date before the real deadline.** If the deadline is more than 2 days away, the app
   suggests finishing at the halfway point. The calendar shows the target, with a small marker on the
   real deadline. The user can change or refuse it.
4. **When time runs out**, the app asks: **Done**, **+10 min** (once only), or **Split the task**.
5. **It learns.** After 5 finished tasks, the app compares estimates with actual time. If tasks keep
   going over, it stops tightening and says so: "Your tasks usually take 1.4x your estimate."

A task over 90 minutes gets a suggestion to split it.

### 5.6 Focus timer
- Press **Start** on a task to begin a countdown using its time limit
- Pause, finish early, or add the one-time 10 minutes
- Uses the saved start time, so it stays correct if the app closes or the screen turns off
- Saves the actual time for Parkinson's Law and Weekly review
- A free 25/5 Pomodoro mode works without a task

### 5.7 Health (logged by hand)
- Water: one tap adds a glass, with an adjustable daily goal
- Sleep: bedtime and wake time, hours calculated
- Exercise: type and minutes
- Mood: 5 levels with an optional note
- 7-day and 30-day charts
- It only records data. It gives no medical advice.

### 5.8 Motivation
- One quote a day, from a list stored inside the app so it works offline
- The user can add personal quotes
- Goals with a target number and progress
- Habits with chosen days. A day that is not scheduled does not break the streak.

### 5.9 Templates
- **OJT hours log:** date, time in, time out, break, what I did. Calculates hours per day, total,
  remaining hours and estimated finish date. The target is editable (example: 486 hours).
- **Email drafts:** internship application, follow-up, thank you, excuse letter. Blanks such as
  `[Company]` are filled in with a small form, followed by a **Copy** button.
- Also: meeting notes, class notes, project plan
- Any page can be saved as a template

### 5.10 Weekly review
- Opens every Sunday and can be viewed any time
- Tasks done and missed, focus time, estimate vs actual, average sleep, water, mood and streaks
- Three questions: What went well? What didn't? What is the focus next week?
- Saved as a note. Calculated on the device, so it works offline.

### 5.11 Reminders
- **Android:** scheduled on the phone, so they work offline and with the app closed
- **Windows/Linux:** work while the app is running, including minimized to the tray. Option to start with the computer.
- **Known limit:** a reminder created on the PC reaches the phone only after the phone app is opened
  and has synced. Fixing this needs a push server, which is outside the free plan.
- Some Android phones stop background apps to save battery. The app needs a **Test reminder**
  button and a short guide for turning off battery restrictions.

---

## 6. Data in Firebase

Text, numbers and dates only.

```
users/{uid}
  settings           theme, water goal, Parkinson %, week start
  pages/{id}         title, content, parentId, order, updatedAt, deletedAt
    versions/{id}    content, savedAt, deviceName
  tasks/{id}         title, notes, priority, deadline, targetDate, estimateMin,
                     limitMin, actualMin, status, reminderAt, repeat, pageId,
                     completedAt, updatedAt, deletedAt
  focusSessions/{id} taskId, startedAt, endedAt, minutes, updatedAt
  health/{date}      water, sleepStart, sleepEnd, exercise, mood, moodNote, updatedAt
  habits/{id}        name, days, checkins, updatedAt, deletedAt
  goals/{id}         name, target, current, unit, updatedAt, deletedAt
  hoursLogs/{id}     name, targetHours, updatedAt, deletedAt
    entries/{id}     date, timeIn, timeOut, breakMin, work, updatedAt, deletedAt
  templates/{id}     name, content, updatedAt, deletedAt
  quotes/{id}        text, author, updatedAt, deletedAt
```

### Security
Each user can open only their own data:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
      match /{document=**} {
        allow read, write: if request.auth != null && request.auth.uid == uid;
      }
    }
  }
}
```

- Logging out clears the local copy on that device.
- The local copy is **not encrypted**. Anyone who can use the computer account could read it.
- Settings has **Export my data** (JSON and Markdown) and **Delete account**.

### Free plan budget (shared by all users of the app)

| Limit | Free amount | How we stay under |
|---|---|---|
| Stored data | 1 GiB | Text only, 10 versions per note |
| Writes | 20,000 a day | Save after typing stops, not on every key |
| Reads | 50,000 a day | Download only what changed |
| Deletes | 20,000 a day | Trash emptied in small batches |

---

## 7. Build order

Each phase ends with something usable. Do not start the next one until its check passes.

| Phase | Build | Check |
|---|---|---|
| 1. Offline core | Login, notes, autosave, sync status, Electron and Capacitor shells | Write a note offline, close the app, reopen, reconnect. It appears on the second device. |
| 2. Tasks | Tasks, calendar, line to task, estimates and time limits | Tick a linked task in the note and it is done in Tasks |
| 3. Focus and reminders | Focus timer, Android and desktop reminders | Phone reminder fires in airplane mode with the app closed |
| 4. Health and motivation | Logs, charts, quotes, goals, habits, Today page | A full day can be logged offline |
| 5. Templates and review | OJT log, email drafts, weekly review | OJT total matches a hand calculation |
| 6. Release | Version history screen, export, delete account, installers | Clean install works on Windows, Ubuntu and Android |

Phase 1 comes first because sync is the riskiest part. If it fails, the rest does not matter.
History copies are saved from phase 1, even though the screen to view them comes in phase 6.

### Tests that must pass before release
1. Edit 20 notes offline, force-close, reopen, reconnect: all 20 upload.
2. Edit the same note offline on two devices, then reconnect both: the losing version is in history.
3. Add water offline on two devices: the total includes both.
4. Log out with unsynced changes: the warning appears.
5. A second account cannot read the first account's data.

---

## 8. Things to expect
- Windows will show an "unknown publisher" warning because the app is not code-signed. Signing certificates usually cost money.
- The APK is installed by hand, not from the Play Store.
- The installer is large because Electron includes a browser.

---

## 9. Assumption to confirm

**[call]** The app is built for Joshua first, with normal accounts so other people could use it later.
A public launch would also need a privacy policy, because the app stores health data, and a check
on the shared free limits.
