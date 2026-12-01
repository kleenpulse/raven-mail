# 0023. On Windows shutdown, Raven holds the session until it has quit

- **Status:** Accepted
- **Date:** 2026-12-01
- **Applies to:** `desktop/main.ts`, `desktop/lifecycle.ts`

## Context

Raven almost never stopped cleanly when Windows shut down, restarted or signed out. `main.log` had no `stopped` line after most nights, so the server, the local database and the cookie store were killed mid-way.

Raven used to start its clean-up from the window's `session-end` event (`WM_ENDSESSION`). That is too late. Since Electron PR #52604 (in 42.9, 43.4 and every version after, so in our 45.2), Electron ends the process as soon as every window has heard `session-end`, unless the app has already started quitting. The OS would kill the process and its children right after anyway. Async work started there never finishes.

## Decision

- On `query-session-end` (`WM_QUERYENDSESSION`), Raven calls `event.preventDefault()` to hold the session, then runs its normal quit: close windows, let in-flight requests finish, flush cookies, stop the server (which closes the database), log `stopped`, exit. Windows then carries on.
- It doesn't hold when it can't or shouldn't: a `critical` (forced) shutdown can't be held, an installer's Restart Manager (`close-app` alone) is let through, and nothing is held once Raven has stopped.
- On `session-end`, `close-app` alone starts the normal quit, since Restart Manager waits for the process. Any other reason only writes `Windows ended the session (...) before Raven stopped` to `main.log`, so an unclean end shows up in the log.
- The choices are pure functions in `desktop/lifecycle.ts` (`onQuerySessionEnd`, `onSessionEnd`) with tests.

## Consequences

- During a shutdown, Windows may show Raven for a moment in its list of apps it's waiting for. A clean quit took 443 ms in the test, so it should clear by itself.
- If a window asks "Stay" (unsaved work), the shutdown waits on it. The user can still pick Windows' "Shut down anyway".
- Tested by sending `WM_QUERYENDSESSION` and `WM_ENDSESSION` to a preview window with `SendMessageTimeout`. A real shutdown hasn't been tested yet; check `main.log` for `quitting first` then `stopped` after the next one.
- If Electron changes how it handles `WM_ENDSESSION` again, re-check this.
