# Complete package: weaknesses found, and what was done

**Goal:** anyone can download LockIN and use it, on a phone, with nothing to set up.

| # | Weakness | Fix |
|---|---|---|
| 1 | The app did nothing without a Firebase project compiled in, so a public APK was a dead end | Use it without an account; data stays on the device |
| 2 | Sync could only be set up by building from source | "Set up sync" takes your Firebase config inside the app |
| 3 | No way from "no account" to an account | One button adds the device's data to the account |
| 4 | Login screen: no explanation, grey main button, "Something went wrong" for fixable setup errors | Redone |
| 5 | The web app itself did not open offline | Service worker; the site can be installed |
| 6 | Phone: text-only navigation, no undo while writing, page not fitted to the notch and gesture bar | Icons, Undo and Redo, safe areas |
| 7 | No signed APK, Android never built in CI | `npm run android:apk`, a CI job |
| 8 | No download in the README | GitHub release, linked |

## Without an account

- **Approach:** the same Firestore cache with its network off, under the fixed user id `local`, in a database of its own.
  Every screen and repository works unchanged. A second storage layer would have meant two implementations of each of the
  eleven collections, and two sets of bugs.
- `src/firebase/mode.ts` decides once per page load. `isOnline()` is false, so screens trust what is on the device;
  `src/sync/authority.ts` replaces "ask the server" and "wait for the server" where the code needs a final answer.
- **Cost of the approach:** Firestore keeps every write until a server confirms it. After 1,500 writes the next start
  copies the documents into a fresh database and switches to it (`src/local/compact.ts`). The old database is removed only
  a minute after the switch, and never while another window has it open.
- **Moving to an account** is a restore: it adds what is missing, overwrites nothing, and can be repeated. The local copy
  is removed only when everything arrived.
- Never automatic: a shared device may hold someone else's notes.

## Own Firebase project

The pasted text is searched for the four public config values and never run. The own project wins over the built-in one.
Google login needs the project the app was built with, so it is hidden there; email and password works.
