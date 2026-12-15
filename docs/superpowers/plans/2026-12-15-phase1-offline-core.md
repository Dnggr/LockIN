# LockIN Phase 1: Offline Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A logged-in user can write nested notes with no internet, close and reopen the app, reconnect, and see the same notes on a second device, on Windows/Linux (Electron) and Android (Capacitor).

**Architecture:** One React + TypeScript web app (Vite) is wrapped by Electron for desktop and Capacitor for Android. All reads come from Firestore's persistent on-device cache through a cache-only listener. A separate "delta" listener pulls only documents changed on the server since the last sync into that cache. Writes are never awaited by the UI: a `SyncTracker` watches them and drives the sidebar sync label.

**Tech Stack:** Node 24, Vite 8, React 19, TypeScript, Tailwind 4 (`@tailwindcss/vite`), react-router 8 (hash router), zustand 5, TipTap 3, @dnd-kit/sortable 10, firebase 13, firebase-tools 15 (emulators), Vitest 5, Playwright, Electron 45 + electron-builder 26, Capacitor 9 + `@capacitor-firebase/authentication` 9 + `@capacitor/app`.

**Spec:** `docs/superpowers/specs/2026-12-15-lockin-design.md` (Phase 1 row of section 7, plus sections 3, 5.1, 5.2 and 6)

## Global Constraints

- App ID (Android `applicationId`, Electron `appId`): `com.lockin.app`. **Placeholder until Joshua confirms. It must not change after the first install,** because it fixes where on-device data lives and the Firebase Android registration.
- `package.json` `name`: `lockin`. `productName`: `LockIN` (placeholder display name, safe to change later).
- Never `await` a Firestore write in a UI path. Every write goes through `SyncTracker.run`.
- No Firestore transactions anywhere. `writeBatch` is allowed (it works offline).
- Firestore cache: `persistentLocalCache({ tabManager: persistentSingleTabManager(getPlatform() === 'web' ? undefined : { forceOwnership: true }), cacheSizeBytes: CACHE_SIZE_UNLIMITED })`. *(Amended by final-review ruling R10: on Electron/Android a fast relaunch after a hard kill would otherwise fall back to a memory cache. Task 11's single-instance lock and Android's single WebView guarantee one owner.)*
- Autosave fires 2000 ms after typing stops, and immediately when the note closes or the app is hidden.
- Delete = set `deletedAt` (Trash). **No hard deletes in Phase 1** **[call]**: the delta listener only sees documents that still exist, so a hard delete would never reach a device that was closed at the time. `Delete forever` and the 30-day purge come in Phase 6 as tombstone writes.
- Note content is TipTap JSON **stored as a string** (avoids Firestore's 20-level map nesting limit). Limit 500 KB = `500_000` UTF-8 bytes of that string. Warning from `450_000` bytes **[call]**.
- Keep the last 10 history copies per note. Copies are auto-ID docs, so devices never overwrite each other's copy.
- Sync labels, exact copy: `Synced`, `Saving`, `Offline, changes saved on this device`, `Sync error` (+ `Retry` button).
- Logout warning, exact copy: `Not uploaded yet. Stay logged in or discard.` Buttons: `Stay logged in`, `Discard and log out`.
- Stable storage origin: Electron serves the app from `app://lockin/` (custom protocol registered as `standard` + `secure`, never `file://`). Capacitor pins `server.androidScheme: 'https'`, `server.hostname: 'localhost'`.
- Dark mode is the default. Light/System are selectable in Settings and stored in `localStorage` (`lockin.theme`) for now **[call]**. Syncing settings comes in a later phase.
- Search (`Ctrl+K`), `Delete forever` and the 30-day automatic Trash purge are **not** in Phase 1 **[call]**: search moves to the start of Phase 2; the other two move to Phase 6. The Version history *screen* is Phase 6 (spec). The copies are saved from Phase 1.
- Installers for Windows and GitHub Actions are Phase 6. Phase 1 builds a Linux AppImage locally and a debug APK.

## Prerequisites (human steps, not tasks)

Tasks 1–9 need only P1. Do P2 before Task 10, P3 before Task 11, P4 before Task 12.

- **P1. Node 24.** `nvm install 24 && nvm use 24` (nvm is already installed). The repo gets an `.nvmrc` containing `24` in Task 1. The Capacitor 9 CLI refuses Node 20.
- **P2. Firebase project.** Create the project, enable Authentication (Email/Password + Google) and Cloud Firestore (production mode), and register a Web app. Copy its config into `.env.local` (keys in `.env.example`). Install the CLI with `npx firebase login`.
- **P3. Desktop Google client.** In Google Cloud Console (same project), go to APIs & Services → Credentials → OAuth client ID → type **Desktop app**. Put the ID and secret into `.env.local` as `GOOGLE_DESKTOP_CLIENT_ID` / `GOOGLE_DESKTOP_CLIENT_SECRET`. A desktop "secret" is not confidential by Google's design.
- **P4. Android.** Install Android Studio. Set `ANDROID_HOME` and use the JDK bundled with Android Studio (JBR 21) for Gradle via `JAVA_HOME`. Do not use the system JDK 25: Capacitor 9's Gradle template is not verified against it. In Firebase, add an Android app with ID `com.lockin.app` and the debug SHA-1 from `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android` (the keystore appears after Android Studio's first build of any project), then download `google-services.json`.

## File Structure

```
.nvmrc  .env.example  .env.e2e  index.html  package.json  tsconfig*.json  vite.config.ts
firebase.json  firestore.rules  firestore.indexes.json  playwright.config.ts
electron/main.ts  electron/preload.ts  electron/googleAuth.ts  electron/tsconfig.json
electron-builder.yml  capacitor.config.ts  android/ (generated)
src/
  main.tsx  App.tsx  index.css
  platform.ts            platform detection, device name, desktop bridge types
  firebase/app.ts        firebaseApp, auth, db singletons; emulator hookup
  sync/syncTracker.ts    write tracking -> SyncStatus
  sync/syncCursor.ts     last-synced server time per uid
  sync/flushRegistry.ts  flush-on-exit registry + waitForLocalCommit
  sync/SyncBadge.tsx
  notes/pageModel.ts     Page type and pure functions (order, tree, size)
  notes/pagesRepo.ts     all page reads/writes
  notes/versionsRepo.ts  history copies + prune
  notes/pagesStore.ts    zustand store fed by the listeners
  notes/autosaver.ts     debounce/flush logic (framework-free)
  notes/NoteEditor.tsx   TipTap editor + size guard
  notes/NoteView.tsx     title + editor + autosave wiring
  notes/PageTree.tsx     sidebar tree, drag reorder, add subpage, trash
  notes/TrashView.tsx
  auth/authService.ts  auth/AuthGate.tsx  auth/LoginScreen.tsx  auth/LogoutDialog.tsx
  layout/AppShell.tsx  layout/SettingsView.tsx  layout/theme.ts
tests/unit/  tests/rules/  tests/emulator/  tests/e2e/
docs/SETUP.md
```

## Review Focus

1. **Force-close within the 2 s debounce:** typed text must already be in the local queue. `pagehide`/`visibilitychange` flush, Electron holds the window close until the flush is committed locally, Android flushes on `pause`. A hard kill (task manager / `kill -9`) can lose at most the last 2 s, and `docs/SETUP.md` says so. Pinned in Task 7 and Task 11.
2. **App restarted offline with writes queued from a previous session:** the label must read `Offline, changes saved on this device`, never `Synced`, and the logout warning must appear. Pinned in Task 4 (startup state) and Task 9 (e2e).
3. **Switching notes quickly:** a pending debounce for note A must be saved to note A, never to note B. Pinned in Task 7.
4. **Wrong device clock:** a change from a device whose clock is hours behind must still reach other devices. The delta cursor uses server time (`syncedAt`), never `updatedAt`. Pinned in Task 5.
5. **A remote edit arrives for the note that is open:** if the editor has no unsaved edits it shows the new text; if it has, the local text is kept (and the remote one is safe in its device's history). Pinned in Task 8.

---

### Task 1: Project scaffold

**Files:**
- Create: `.nvmrc`, `package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `.env.example`, `.gitignore`
- Test: `tests/unit/smoke.test.tsx`

**Interfaces:**
- Produces: npm scripts `dev`, `build` (`tsc -b && vite build`), `test` (`vitest run tests/unit`). `App` renders inside `HashRouter`. `vite.config.ts` sets `base: './'` (needed for `app://` and Capacitor) and Vitest `environment: 'jsdom'` with `@testing-library/jest-dom`.

- [ ] **Step 1:** Scaffold with `npm create vite@latest . -- --template react-ts`, then add `tailwindcss @tailwindcss/vite react-router zustand` and dev deps `vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event`. Write `.nvmrc` = `24`. `.gitignore` adds `.env.local`, `dist`, `dist-e2e`, `dist-electron`, `electron/generated`, `release`, `android/app/google-services.json`.
- [ ] **Step 2: Write the failing test** `smoke.test.tsx`: `render(<App />)` → `expect(document.documentElement).toHaveClass('dark')` (dark is the default theme).
- [ ] **Step 3:** Run `npm test`. Expected: FAIL (no `dark` class).
- [ ] **Step 4:** `src/main.tsx` adds class `dark` to `<html>` before render (Task 9 replaces this with `theme.ts`). `index.css` = `@import "tailwindcss"; @custom-variant dark (&:where(.dark, .dark *));`. `.env.example` lists `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_USE_EMULATOR`, `GOOGLE_DESKTOP_CLIENT_ID`, `GOOGLE_DESKTOP_CLIENT_SECRET`.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: PASS, `dist/index.html` exists.
- [ ] **Step 6:** Commit `chore: scaffold vite react app`.

### Task 2: Firebase init, emulators and security rules

**Files:**
- Create: `src/firebase/app.ts`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `.env.e2e`
- Test: `tests/rules/rules.test.ts`

**Interfaces:**
- Produces: `export const firebaseApp: FirebaseApp; export const auth: Auth; export const db: Firestore` from `src/firebase/app.ts`. Auth uses `initializeAuth(firebaseApp, { persistence: indexedDBLocalPersistence })` (no popup resolver: it breaks in Electron/Capacitor). Firestore uses `initializeFirestore` with the cache settings in Global Constraints. When `import.meta.env.VITE_USE_EMULATOR === 'true'`, connect to the Firestore emulator on `127.0.0.1:8080` and the Auth emulator on `http://127.0.0.1:9099`.
- Produces: script `test:emu` = `firebase emulators:exec --project demo-lockin --only firestore,auth "vitest run tests/rules tests/emulator"`. `.env.e2e` sets `VITE_USE_EMULATOR=true`, `VITE_FIREBASE_PROJECT_ID=demo-lockin` and dummy values for the other keys.

- [ ] **Step 1:** Add `firebase` and dev deps `firebase-tools @firebase/rules-unit-testing`. `firebase.json` declares `firestore.rules`, `firestore.indexes.json` and emulator ports firestore 8080 / auth 9099.
- [ ] **Step 2: Write the failing tests** (`initializeTestEnvironment({ projectId: 'demo-lockin', firestore: { rules } })`):
  - `owner can read and write own pages`: `assertSucceeds(setDoc(doc(alice, 'users/alice/pages/p1'), {title:'x'}))` and `assertSucceeds(getDoc(...))`.
  - `second account cannot read first account data`: `assertFails(getDoc(doc(bob, 'users/alice/pages/p1')))`, and the same for `users/alice/pages/p1/versions/v1` (spec release test 5).
  - `signed-out user cannot read`: `assertFails(getDoc(doc(unauth, 'users/alice')))`.
- [ ] **Step 3:** Run `npm run test:emu`. Expected: FAIL (empty rules file denies the owner).
- [ ] **Step 4:** Write `firestore.rules` exactly as in spec section 6.
- [ ] **Step 5:** Run `npm run test:emu`. Expected: 3 PASS.
- [ ] **Step 6:** Commit `feat: firebase init and security rules`.

### Task 3: Page model (pure functions)

**Files:**
- Create: `src/notes/pageModel.ts`
- Test: `tests/unit/pageModel.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface Page { id: string; title: string; content: string; parentId: string | null; order: number;
                   updatedAt: number; syncedAt: Timestamp | null; deletedAt: number | null }
  interface TreeNode { page: Page; children: TreeNode[] }
  const NOTE_LIMIT_BYTES = 500_000, NOTE_WARN_BYTES = 450_000
  orderBetween(before: number | null, after: number | null): number
  contentBytes(content: string): number            // UTF-8 bytes
  sizeState(bytes: number): 'ok' | 'near' | 'full'
  buildTree(pages: Page[]): TreeNode[]
  descendantIds(pages: Page[], id: string): string[]
  trashRoots(pages: Page[]): Page[]
  ```

- [ ] **Step 1: Write the failing tests:**
  - `orderBetween(null, null) === 1000`; `orderBetween(null, 1000) === 0`; `orderBetween(1000, null) === 2000`; `orderBetween(1000, 2000) === 1500`.
  - `contentBytes('é') === 2`.
  - `sizeState(449_999)==='ok'`, `sizeState(450_000)==='near'`, `sizeState(500_000)==='full'`.
  - `buildTree` sorts siblings by `order` then `id`; nests by `parentId`; leaves out deleted pages; a **live** page whose ancestor chain reaches a deleted page is shown at the root *(amended by final-review ruling R11: a subpage added on another device under a parent trashed elsewhere must stay reachable)*. A normal trash cascade marks the whole subtree deleted, so it is still hidden. Puts a page whose parent id does not exist at the root.
  - `descendantIds` for A→B→C returns `['B','C']` (any order, compare sorted).
  - `trashRoots` returns deleted pages whose parent is not deleted, newest `deletedAt` first.
- [ ] **Step 2:** Run `npx vitest run tests/unit/pageModel.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement in `src/notes/pageModel.ts`. `orderBetween`: both null → 1000; only `after` → `after - 1000`; only `before` → `before + 1000`; else the midpoint.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit `feat: page model`.

### Task 4: Sync tracker, cursor, flush registry and sync badge

**Files:**
- Create: `src/sync/syncTracker.ts`, `src/sync/syncCursor.ts`, `src/sync/flushRegistry.ts`, `src/sync/SyncBadge.tsx`, `src/sync/index.ts`
- Test: `tests/unit/syncTracker.test.ts`, `tests/unit/syncCursor.test.ts`, `tests/unit/SyncBadge.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  type SyncStatus = { kind: 'synced' } | { kind: 'saving' } | { kind: 'offline' } | { kind: 'error'; message: string }
  interface SyncTracker {
    run(op: () => Promise<unknown>): void   // starts op, marks pending, catches rejection -> error, keeps op for retry
    notifyPending(): void                     // pending until a fresh waitForPendingWrites() resolves
    retry(): void                             // re-runs failed ops, clears error
    hasUnsynced(): boolean                    // pending || failed ops
    getStatus(): SyncStatus
    subscribe(cb: (s: SyncStatus) => void): () => void
  }
  createSyncTracker(deps: { waitForPendingWrites: () => Promise<void>; isOnline: () => boolean;
                            onOnlineChange: (cb: () => void) => () => void }): SyncTracker
  createSyncCursor(storage: Storage, uid: string): { get(): Timestamp; advance(t: Timestamp): void; clear(): void }
  // key `lockin.cursor.<uid>.pages`, stored as millis; get() = Timestamp.fromMillis(stored ?? 0); advance only moves forward
  registerFlush(fn: () => void): () => void
  flushAll(): void
  waitForLocalCommit(db: Firestore): Promise<void>
  ```
- `src/sync/index.ts` also exports the app singleton `syncTracker` wired to `db`, `navigator.onLine` and the `online`/`offline` events. Unit tests use `createSyncTracker` with fakes.

- [ ] **Step 1: Write the failing tests** (`syncTracker.test.ts`, fake deps where `waitForPendingWrites` returns a controllable deferred):
  - `starts unknown-pending: offline at startup shows offline`: create with `isOnline=false`, call `notifyPending()` with the wait never resolving → `getStatus().kind === 'offline'` and `hasUnsynced() === true` (Review Focus 2).
  - `saving while online, synced after the wait resolves`.
  - `only the latest wait clears pending`: two `run`s, resolve the first wait only → still `saving`.
  - `rejected write shows error and retry re-runs it`: op rejects once → `{kind:'error'}`. `retry()` calls the op again; it resolves → not error.
  - `going online flips offline to saving` via the `onOnlineChange` callback.
  - `syncCursor.test.ts`: `get()` is millis 0 initially; `advance(t2)` then `advance(t1 < t2)` leaves `t2`; separate uids don't share.
  - `SyncBadge.test.tsx`: each status renders its exact label from Global Constraints; `error` renders a `Retry` button that calls `retry`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sync*`. Expected: FAIL.
- [ ] **Step 3:** Implement. `notifyPending`: bump a generation counter, set pending, then `waitForPendingWrites().then(() => { if (gen === current) pending = false })`. `run` = `notifyPending()` + `op().catch(...)`. Status: failed ops → `error`; else pending → `isOnline() ? 'saving' : 'offline'`; else `synced`. `waitForLocalCommit(db)` = `getDocFromCache(doc(db, '__lockin/commit'))` with the not-found error swallowed. Firestore runs local operations in order, so this resolves only after earlier writes are in IndexedDB.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: sync tracker and status badge`.

### Task 5: Pages and versions repositories

**Files:**
- Create: `src/notes/pagesRepo.ts`, `src/notes/versionsRepo.ts`
- Test: `tests/emulator/pagesRepo.test.ts`, `tests/emulator/versionsRepo.test.ts`

**Interfaces:**
- Consumes: `Page`, `descendantIds` (Task 3); `SyncTracker.run`, `createSyncCursor` (Task 4).
- Produces:
  ```ts
  interface RepoCtx { db: Firestore; uid: string; run: (op: () => Promise<unknown>) => void }
  createPage(ctx, input: { parentId: string | null; order: number; title?: string }): string   // id returned synchronously
  savePage(ctx, id: string, patch: Partial<Pick<Page, 'title' | 'content' | 'parentId' | 'order'>>): void
  trashPage(ctx, pages: Page[], id: string): void       // one writeBatch: page + descendants get the same deletedAt
  restorePage(ctx, pages: Page[], id: string): void     // clears deletedAt on page + descendants with that same deletedAt;
                                                        // parentId -> null if the parent is still deleted
  listenLocalPages(ctx, cb: (pages: Page[], hasPendingWrites: boolean) => void): Unsubscribe
  listenRemoteChanges(ctx, cursor: SyncCursor): Unsubscribe
  interface Version { id: string; content: string; savedAt: number; deviceName: string }
  const MAX_VERSIONS = 10
  saveVersion(ctx, pageId: string, content: string, deviceName: string): void
  listVersions(ctx, pageId: string): Promise<Version[]>   // newest first
  ```
- Every write sets `updatedAt: Date.now()` and `syncedAt: serverTimestamp()`. `createPage` defaults: `title: ''`, `content: ''`, `deletedAt: null`.
- `listenLocalPages` = `onSnapshot(pagesCol, { source: 'cache', includeMetadataChanges: true })`. `listenRemoteChanges` = `onSnapshot(query(pagesCol, where('syncedAt', '>', cursor.get())))`. On each snapshot with `!metadata.fromCache`, advance the cursor to the max `syncedAt` among docs where `!doc.metadata.hasPendingWrites` and `syncedAt` is non-null, read with `doc.get('syncedAt', { serverTimestamps: 'none' })`, so a device-clock estimate never enters the cursor. It renders nothing: it only fills the cache.
- `saveVersion` = `addDoc` to `users/{uid}/pages/{pageId}/versions`, then prune: `getDocs(orderBy('savedAt','desc'))` and delete everything after the 10th. Plain deletes, not awaited by callers.

Tests run in Node against the emulator with `initializeFirestore(app, { localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }) })` (the default eager collector would drop documents no listener holds), signed in as a test user through the Auth emulator.

- [ ] **Step 1: Write the failing tests:**
  - `createPage then savePage updates the doc` (read back with `getDoc`).
  - `local listener receives pages fetched only by the delta listener`: device 1 creates a page. Device 2 runs `listenLocalPages` and `listenRemoteChanges`, with no other query. Device 2's local callback eventually includes the page. This proves the read/sync split.
  - `cursor ignores pending local writes`: device 2 writes offline. The cursor value is unchanged until the write is acknowledged.
  - `queued offline writes upload on reconnect`: `disableNetwork`, create and save 20 pages, `enableNetwork`, `waitForPendingWrites` → a second Firestore instance (second app, same user) sees 20 pages. Spec release test 1, minus the restart, which Task 9 covers.
  - `trash cascades and restore brings children back`: A→B→C, trash A → all three share one `deletedAt`. Restore A → all three `deletedAt === null`.
  - `restore of a child whose parent is still in Trash moves it to the root`.
  - `delta listener receives a change written with a stale client clock` (Review Focus 4): device 2 sets its cursor past device 1's initial sync. Device 1 writes with `Date.now` stubbed to 3 hours ago. Device 2's `listenRemoteChanges` puts the page into device 2's cache (`getDocFromCache` succeeds).
  - `saveVersion keeps only the newest 10`: 12 saves → `listVersions` returns 10, newest first.
- [ ] **Step 2:** Run `npm run test:emu`. Expected: new tests FAIL.
- [ ] **Step 3:** Implement both repos.
- [ ] **Step 4:** Run `npm run test:emu`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: pages and versions repositories`.

### Task 6: Auth (email, reset, Google bridge, logout)

**Files:**
- Create: `src/platform.ts`, `src/auth/authService.ts`, `src/auth/AuthGate.tsx`, `src/auth/LoginScreen.tsx`, `src/auth/LogoutDialog.tsx`
- Test: `tests/unit/authService.test.ts`, `tests/unit/LoginScreen.test.tsx`, `tests/unit/LogoutDialog.test.tsx`

**Interfaces:**
- Consumes: `auth`, `db` (Task 2); `syncTracker`, `flushAll`, `waitForLocalCommit` (Task 4).
- Produces:
  ```ts
  // platform.ts
  type Platform = 'electron' | 'android' | 'web'
  interface DesktopBridge { hostname: string; googleSignIn(): Promise<{ idToken: string }>;
                            onBeforeClose(cb: () => Promise<void>): void }
  declare global { interface Window { lockin?: DesktopBridge } }
  getPlatform(): Platform                 // window.lockin -> electron; Capacitor.getPlatform()==='android' -> android
  getDeviceName(): string                 // localStorage 'lockin.deviceName', default: hostname | 'Android phone' | 'Browser'
  setDeviceName(name: string): void
  // authService.ts
  signUpEmail(email: string, password: string): Promise<void>
  signInEmail(email: string, password: string): Promise<void>
  resetPassword(email: string): Promise<void>
  signInGoogle(): Promise<void>          // electron: bridge idToken; android: Task 12; web: throws
  signOutAndClear(): Promise<void>
  friendlyAuthError(code: string): string
  useAuthUser(): { user: User | null; ready: boolean }
  ```
- `signOutAndClear` order: `flushAll()` → `await waitForLocalCommit(db)` → `await terminate(db)` → `await clearIndexedDbPersistence(db)` → `await signOut(auth)` → remove every `localStorage` key starting `lockin.cursor.` → `location.reload()`.
- `AuthGate` renders `LoginScreen` when signed out. Auth state comes from local storage, so it resolves offline; until `ready`, render an empty frame, never a spinner.
- The log-out control (lives in Settings, Task 9) calls `syncTracker.hasUnsynced()`: true → `LogoutDialog`, false → `signOutAndClear()`.

- [ ] **Step 1: Write the failing tests** (mock `firebase/auth` and `firebase/firestore` with `vi.mock`):
  - `signOutAndClear runs in order`: the call log equals `['flushAll','localCommit','terminate','clearIndexedDbPersistence','signOut','reload']`, and `lockin.cursor.u1.pages` is removed from localStorage while `lockin.theme` stays.
  - `friendlyAuthError('auth/wrong-password')` → `'Wrong email or password.'`; `'auth/network-request-failed'` → `'No internet. The first login on this device needs internet.'`; an unknown code → `'Something went wrong. Try again.'`
  - `LoginScreen`: submitting calls `signInEmail` with the typed values. "Forgot password?" with an email calls `resetPassword` and shows `Password reset email sent.` The `Continue with Google` button is hidden when `getPlatform()==='web'`.
  - `LogoutDialog`: shows `Not uploaded yet. Stay logged in or discard.`. `Stay logged in` calls `onCancel`. `Discard and log out` calls `onDiscard`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add dep `@capacitor/core` (needed by `getPlatform`; it is safe in a plain browser). Electron Google: `signInWithCredential(auth, GoogleAuthProvider.credential(idToken))`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: auth and logout`.

### Task 7: Autosaver

**Files:**
- Create: `src/notes/autosaver.ts`
- Test: `tests/unit/autosaver.test.ts`

**Interfaces:**
- Consumes: `registerFlush` (Task 4).
- Produces:
  ```ts
  const AUTOSAVE_DELAY_MS = 2000
  interface Autosaver {
    change(pageId: string, title: string, content: string): void  // (re)start the timer for this page
    flush(): void                                                    // save every pending page now
    close(pageId: string): void                                      // flush; if edited since the last copy -> onHistory
    appHidden(): void                                                // flush + history copy for edited pages
    isDirty(pageId: string): boolean                                 // unsaved local edits exist
    dispose(): void
  }
  createAutosaver(deps: { save: (id: string, title: string, content: string) => void;
                          onHistory: (id: string, content: string) => void }): Autosaver
  installExitFlush(a: Autosaver): () => void  // pagehide + visibilitychange(hidden) -> appHidden(); registerFlush(a.flush)
  ```
- History copies are also saved on app-hidden, not only on close **[call]**. Without this, a note left open on two devices would have no copy of the losing version (spec release test 2).

- [ ] **Step 1: Write the failing tests** (`vi.useFakeTimers()`):
  - `saves 2000 ms after the last change`: changes at 0 and 1500 ms → no save at 3000, one save at 3500 with the last content.
  - `switching notes keeps each page's own content` (Review Focus 3): `change('A','a','A1')`, then `change('B','b','B1')` 500 ms later, then `flush()` → saved exactly `('A','a','A1')` and `('B','b','B1')`.
  - `close saves immediately and writes one history copy`; `close` with no edits writes neither.
  - `pagehide flushes pending text` (Review Focus 1): change, dispatch `pagehide` → save called before any timer runs.
  - `visibilitychange hidden writes a history copy for edited pages`.
  - `isDirty` is true after `change` and false after the save.
- [ ] **Step 2:** Run `npx vitest run tests/unit/autosaver.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement, with one timer per page id.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat: autosaver`.

### Task 8: Store, note editor and note view

**Files:**
- Create: `src/notes/pagesStore.ts`, `src/notes/autosaverInstance.ts`, `src/notes/NoteEditor.tsx`, `src/notes/NoteView.tsx`
- Modify: `src/main.tsx`
- Test: `tests/unit/pagesStore.test.ts`, `tests/unit/NoteView.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 4, 5, 7.
- Produces:
  ```ts
  usePagesStore: { pages: Page[]; loaded: boolean; start(uid: string): () => void }
  // start(): listenLocalPages -> set pages; if hasPendingWrites -> syncTracker.notifyPending();
  //          listenRemoteChanges(createSyncCursor(localStorage, uid)); syncTracker.notifyPending() once
  <NoteEditor content={string} onChange={(json: string) => void} sizeState={'ok'|'near'|'full'} />
  <NoteView pageId={string} />   // route #/page/:id
  // autosaverInstance.ts: export const autosaver = createAutosaver({ save -> savePage, onHistory -> saveVersion });
  // main.tsx calls installExitFlush(autosaver) once at startup
  ```
- Editor: TipTap `StarterKit` (headings, bold, lists, quote, code block, link) + `TaskList`/`TaskItem`. Size guard: when `sizeState==='full'`, a `filterTransaction` rejects document-growing transactions. Show banner `Note is full (500 KB). New text will not be added.`; when `near`, show `This note is close to the 500 KB limit.`. Text is never dropped.
- Remote update (Review Focus 5): when the store's page content changes and `autosaver.isDirty(id)` is false, the editor runs `setContent` with the new content. When it is dirty, keep the local text.
- NoteView wires `autosaver.change` on title/editor change; on unmount or `pageId` change it calls `autosaver.close(prevId)`. `save` → `savePage`. `onHistory` → `saveVersion(ctx, id, content, getDeviceName())`.

- [ ] **Step 1: Write the failing tests:**
  - `pagesStore`: with `listenLocalPages` mocked to emit two pages and `hasPendingWrites=true`, `pages` has length 2 and `syncTracker.notifyPending` was called.
  - `NoteView`: typing in the title then advancing 2000 ms calls `savePage` once with the title. A store update with new content while not dirty updates the editor text. While dirty, the editor keeps the typed text. With content of 500_000 bytes the "full" banner text is shown.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add deps `@tiptap/react @tiptap/starter-kit @tiptap/extension-task-list @tiptap/extension-task-item` (add `@tiptap/extension-link` only if StarterKit 3 does not already include Link).
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: note editor with autosave`.

### Task 9: App shell, page tree, trash, settings and end-to-end offline tests

**Files:**
- Create: `src/layout/AppShell.tsx`, `src/layout/SettingsView.tsx`, `src/layout/theme.ts`, `src/notes/PageTree.tsx`, `src/notes/TrashView.tsx`, `playwright.config.ts`, `tests/e2e/helpers.ts`, `tests/e2e/phase1.spec.ts`
- Modify: `src/App.tsx`, `src/main.tsx`, `src/sync/index.ts` (e2e-only offline flag and `window.__lockinTest`), `package.json`, `.gitignore`
- Test: `tests/unit/PageTree.test.tsx`, `tests/e2e/phase1.spec.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: routes `#/` (empty-state "Create your first page"), `#/page/:id`, `#/trash`, `#/settings`. `theme.ts`: `applyTheme(t: 'dark'|'light'|'system')`, default `dark`, key `lockin.theme`. Script `test:e2e` = `vite build --mode e2e --outDir dist-e2e && firebase emulators:exec --project demo-lockin --only firestore,auth "playwright test"`, serving `dist-e2e` with `vite preview --outDir dist-e2e --port 4173`. The e2e build never goes into `dist`, so its test hooks can't be packaged.
- **Desktop (≥ 768 px):** left sidebar = `Notes` header with `+`, page tree, `Trash`, `Settings`, `SyncBadge` at the bottom. **Phone (< 768 px):** bottom bar = `Notes`, `More` (More lists Trash, Settings and the sync label) **[call]**. Today/Tasks/Calendar are added by the phases that build them.
- PageTree: expand/collapse, `+` on hover adds a subpage (`orderBetween(lastChild.order, null)`), drag reorders **within the same parent only** using `@dnd-kit/sortable`, writing only the moved page's `order` **[call]**. A context menu item `Move to Trash` calls `trashPage`.
- TrashView: lists `trashRoots` with `Restore`. No `Delete forever` in Phase 1.
- Settings: theme select, device name field, `Log out` (Task 6 logic).

- [ ] **Step 1: Write the failing unit test** `PageTree.test.tsx`: renders nested titles from a fixture. `+` on a page calls `createPage` with that `parentId`. `Move to Trash` calls `trashPage` with that id.
- [ ] **Step 2: Write the failing e2e tests.** Two browser contexts act as two devices, with one email user created through the Auth emulator. Offline is simulated **without** `ctx.setOffline`, which would also block reloading the app itself from `localhost:4173`:
  - `goOffline(ctx)`: `ctx.route(/127\.0\.0\.1:(8080|9099)/, r => r.abort())` (this survives reloads) and set `localStorage['lockin.e2e.offline']='1'`. In `--mode e2e` only, `src/sync/index.ts` reads `isOnline()` from that flag instead of `navigator.onLine`, so the badge shows the offline label. `goOnline(ctx)` reverses both and dispatches `online`.
  - Before every simulated close (`page.reload()`), call `await page.evaluate(() => window.__lockinTest.commitLocal())`. This runs `flushAll()` then `waitForLocalCommit(db)`, so the test checks the queue and doesn't race the unload. `window.__lockinTest` exists only in `--mode e2e`.
  - `phase 1 check`: A offline → create a page, type `offline hello` → badge shows `Offline, changes saved on this device` → `page.reload()` (stands in for force-close) → text still there → A online → badge `Synced` → B shows `offline hello` without any click.
  - `release test 1`: A offline, create and edit 20 pages, reload, online → B lists 20 pages.
  - `release test 2`: A and B offline, edit the same page differently, each navigates away (closing the note), both online → the emulator REST read of `users/{uid}/pages/{id}/versions` holds both texts.
  - `release test 4`: A offline, edit, Settings → `Log out` → `Not uploaded yet. Stay logged in or discard.` is visible. `Stay logged in` keeps the user on the page.
  - `restart with queued writes` (Review Focus 2): A offline, edit, reload while still offline → badge shows `Offline, changes saved on this device`, not `Synced`.
- [ ] **Step 3:** Run `npm test && npm run test:e2e`. Expected: FAIL.
- [ ] **Step 4:** Implement the shell, tree, trash and settings. Add `@dnd-kit/core @dnd-kit/sortable` and dev dep `@playwright/test` (`npx playwright install chromium`).
- [ ] **Step 5:** Run `npm test && npm run test:e2e`. Expected: all PASS.
- [ ] **Step 6:** Commit `feat: app shell, page tree, trash, e2e offline tests`.

### Task 10: Connect the real Firebase project (needs P2)

**Files:**
- Create: `.firebaserc`, `docs/SETUP.md`

- [ ] **Step 1:** `npx firebase use --add <project-id>` → `.firebaserc`. Then `npx firebase deploy --only firestore:rules`. Expected: `Deploy complete!`
- [ ] **Step 2:** `npm run dev` with `.env.local`. Create an account by email, write a note, reload. Expected: in the Firebase console, `users/{uid}/pages/{id}` exists with `content`, `updatedAt` and `syncedAt`.
- [ ] **Step 3:** Write `docs/SETUP.md`: the prerequisites P1–P4, the env keys, how to run each test suite, and the known limits from spec section 3, plus "a hard kill can lose up to the last 2 seconds of typing".
- [ ] **Step 4:** Commit `chore: connect firebase project and setup guide`.

### Task 11: Electron desktop shell (needs P3)

**Files:**
- Create: `electron/main.ts`, `electron/preload.ts`, `electron/googleAuth.ts`, `electron/tsconfig.json`, `electron-builder.yml`, `scripts/gen-electron-config.mjs`
- Test: `tests/unit/googleAuth.test.ts`

**Interfaces:**
- Consumes: `DesktopBridge` (Task 6), `flushAll`, `waitForLocalCommit` (Task 4).
- Produces:
  ```ts
  // electron/googleAuth.ts
  createPkcePair(): { verifier: string; challenge: string }   // verifier 64 base64url chars; challenge = base64url(sha256(verifier))
  buildAuthUrl(p: { clientId: string; redirectUri: string; challenge: string; state: string }): string
  parseCallback(url: string, expectedState: string): { code: string } | { error: string }
  googleSignIn(clientId: string, clientSecret: string): Promise<{ idToken: string }>
  ```
- Google login uses a **loopback redirect**: a one-shot HTTP server on `127.0.0.1:<random port>`, `shell.openExternal(authUrl)`, then the code is exchanged with PKCE at `https://oauth2.googleapis.com/token`, with a 5-minute timeout. The browser tab shows `You can close this tab and go back to LockIN.` No hosted page and no custom URL scheme are needed.
- `main.ts`: `protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])`, serve `dist/` at `app://lockin/`. In dev, load `VITE_DEV_SERVER_URL`. Use `app.requestSingleInstanceLock()`: a second launch focuses the first window (a second instance would break `persistentSingleTabManager`). `contextIsolation: true`, `nodeIntegration: false`.
- Close handshake: on the window `close`, `preventDefault`, send `app:before-close`. The renderer runs `flushAll(); await waitForLocalCommit(db)` and replies `app:close-ready`. Main then destroys the window, or after a 3 s timeout.
- Client ID/secret embedding: `scripts/gen-electron-config.mjs` reads `.env.local` and writes `electron/generated/config.ts` (`export const GOOGLE_DESKTOP_CLIENT_ID = '...'; export const GOOGLE_DESKTOP_CLIENT_SECRET = '...'`, gitignored). It fails with a clear message if either key is missing. It runs before every `tsc -p electron`.
- Links: `webContents.setWindowOpenHandler` and a `will-navigate` guard send any non-`app://` URL to `shell.openExternal` and keep it out of the app window.
- Scripts: `electron:dev` (vite + electron), `dist:linux` (`vite build && node scripts/gen-electron-config.mjs && tsc -p electron && electron-builder --linux AppImage deb`). `electron-builder.yml`: `appId: com.lockin.app`, `productName: LockIN`, `win.target: nsis` (built in Phase 6).

- [ ] **Step 1: Spike (throwaway, not committed):** with the P3 client, run the loopback flow by hand from a 30-line Node script and call `signInWithCredential` in the dev app. Expected: the Firebase user appears in the console. If Firebase rejects the token's audience, add the desktop client ID under Authentication → Google → "Safelist client IDs from external projects" and retry. Record the outcome in `docs/SETUP.md`.
- [ ] **Step 2: Write the failing tests** `googleAuth.test.ts`:
  - `challenge` equals base64url SHA-256 of `verifier`; `verifier` matches `/^[A-Za-z0-9_-]{64}$/`.
  - `buildAuthUrl` contains `response_type=code`, `code_challenge_method=S256`, `scope=openid%20email%20profile` (or `+`-encoded), the `redirect_uri` and `state`.
  - `parseCallback('http://127.0.0.1:5000/?code=abc&state=s1','s1')` → `{code:'abc'}`; a wrong state → `{error:'state_mismatch'}`; `?error=access_denied` → `{error:'access_denied'}`.
- [ ] **Step 3:** Run `npx vitest run tests/unit/googleAuth.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement `googleAuth.ts`, `main.ts`, `preload.ts` (exposes `window.lockin`) and `electron-builder.yml`. Add deps `electron electron-builder concurrently wait-on`.
- [ ] **Step 5:** Run the unit tests (PASS), then `npm run dist:linux`. Expected: `release/LockIN-*.AppImage` and `.deb` exist.
- [ ] **Step 6: Manual check:** open the AppImage → Google login through the browser works → a link in a note opens in the system browser → write a note → close the window within 1 s of typing → reopen offline (Wi-Fi off) → the text is there.
- [ ] **Step 7:** Commit `feat: electron desktop shell with browser google login`.

### Task 12: Capacitor Android shell (needs P4)

**Files:**
- Create: `capacitor.config.ts`, `android/` (via `npx cap add android`)
- Modify: `src/auth/authService.ts`, `src/main.tsx`

**Interfaces:**
- `capacitor.config.ts`: `appId: 'com.lockin.app'`, `appName: 'LockIN'`, `webDir: 'dist'`, `server: { androidScheme: 'https', hostname: 'localhost' }`, `plugins.FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] }`.
- Android Google: `FirebaseAuthentication.signInWithGoogle()` → `signInWithCredential(auth, GoogleAuthProvider.credential(result.credential.idToken))`.
- `main.tsx`: on Android, `App.addListener('pause', () => autosaver.appHidden())` (in addition to `visibilitychange`).

- [ ] **Step 1:** Add `@capacitor/core @capacitor/android @capacitor/app @capacitor-firebase/authentication` and dev dep `@capacitor/cli`. Run `npx cap add android`, copy `google-services.json` to `android/app/`, then `npm run build && npx cap sync android`.
- [ ] **Step 2:** `cd android && ./gradlew assembleDebug`. Expected: `app/build/outputs/apk/debug/app-debug.apk`.
- [ ] **Step 3: Manual check on the phone:** install the APK → Google login with the phone's account picker → airplane mode → write a note → swipe the app away → reopen (still airplane mode) → the text is there, label `Offline, changes saved on this device` → airplane mode off → `Synced`.
- [ ] **Step 4:** Commit `feat: android shell`.

### Task 13: Phase 1 check (manual, two real devices)

- [ ] **Step 1:** On the Linux AppImage, go offline, write a note, close the app, reopen, go online. On the Android phone (online, same account), the note appears with no button pressed. This is the spec's Phase 1 check.
- [ ] **Step 2:** Repeat with the roles swapped (write on the phone, read on the PC).
- [ ] **Step 3:** Run `npm test && npm run test:emu && npm run test:e2e`. Expected: all PASS. Record the results in the PR description.
- [ ] **Step 4:** Commit any fixes. Phase 2 planning starts only after this passes.
