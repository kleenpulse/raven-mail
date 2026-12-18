# 0034. The Raven bar is a second window that only asks the main window to act

- **Status:** Accepted
- **Date:** 2026-12-18
- **Applies to:** `desktop/bar.ts`, `desktop/bar-window.ts`, `desktop/bar-preload.ts`, `desktop/bridge.ts`, `desktop/main.ts`, `app/bar/page.tsx`, `components/bar/raven-bar.tsx`, `lib/bar/items.ts`, `components/shell/desktop-ask.tsx`

## Context

The desktop app gets a small bar that opens over any app when you press a shortcut. You type, and it finds a person, finds Inbox mail, starts an email or asks your inbox.

It is the app's second window, its first system-wide shortcut, and a new way for a page to tell the main process what to do. Each of those can go wrong: a second window can widen what a page may reach, a shortcut can take keys from other apps, and typed text can end up somewhere it should not.

## Decision

**The bar is a page of the app, in its own window, with its own bridge.**

- The window loads `/bar` from the same local server as the main window, in the same session. So it gets the same per-launch token, the same cookies and the same Content Security Policy. There is no second server, no second port, and the token is never in a URL.
- It has the main window's settings: sandboxed, context-isolated, no Node.js, no webviews, DevTools off in installed builds.
- It has its own preload, `bar-preload.ts`, which gives the page `window.ravenBar` with two calls: `act(action)` and `hide()`. It does not get `window.ravenDesktop`, and the main window does not get `window.ravenBar`.
- Main checks who sent each message. A bar message must come from the bar window's own top frame, on the app's origin, on the `/bar` page (`from` in `bar-window.ts`). The main window's messages must come from the main window, as before. So the bar can't use the main window's channels, and the main window can't use the bar's.
- The bar window may only be on `/bar` (`isBarUrl`). Any other navigation or redirect is stopped. It can open no windows. A link to another site from the bar is dropped; it is not passed to the browser.
- `/bar` is not found on the web: the page checks `RAVEN_DESKTOP_BUILD`, which is empty in web builds. It is in the `robots.ts` disallow list.

**The page sends an action, never a place.**

- `act` takes one of seven shapes (`BarAction` in `bridge.ts`): open Raven, a page by name (mail, overview, people), a message by folder and uid, an Inbox search, a person, a new email, or a question. There is no shape that carries a URL, a path, a file or a channel name.
- `parseBarAction` checks every field and drops the rest: the mailbox key, a uid in range, a bare email address, one line of text with a length limit (200 for a search, 500 for a question). A bad payload is dropped whole. The log says one was dropped and never what it held.
- `barPath` builds the path from the checked action with `URLSearchParams`, then passes it through `openPath`, the same gate links and notifications use. Typed text is always one query value. It can't add a key, change the page or name another mailbox.
- `openPath` now also lets through `q` on `/mail`, `acct` on `/overview`, and `/people` with `a` and `acct`. `raven://` links have their own shorter list (`links.ts`), so they open nothing new.

**It works for one mailbox and says which.**

- The page is rendered for the mailbox the server has as active, which is the one the main window showed last. The footer shows its address. Every action carries that mailbox's key, and the path carries it as `acct`, so the main window switches to it before it opens anything.
- When the bar window gets focus it asks the server again who is signed in. With no mailbox it shows a sign-in line and one button that opens Raven. It loads no mail and no contacts.

**Asking goes through the main window's own Ask.**

- A question is not put in a URL. Main keeps it for up to 30 seconds and tells the main window's page that one is waiting. The page takes it (`DesktopAsk`), switches mailbox first if it has to, and calls the same `useAsk` the command palette calls.
- So everything in [0031](0031-ask-commands-show-the-list-before-they-act.md) still holds. A command typed into the bar shows its list in the main window and changes nothing until you confirm there.
- A question that is not taken in 30 seconds is dropped. It is never asked late.

**The shortcut is one of three, or off.**

- The default is Alt+Shift+Space (Option+Shift+Space on a Mac). The others are Alt+Shift+M and Ctrl+Shift+Space. The choice is saved in `settings.json` as a name from that list, so a hand-edited file can't register some other key.
- You change it or turn it off under "Raven bar shortcut" in the File menu (the Raven menu on a Mac) and the tray menu. "Open the Raven bar" is in the same menus and works with the shortcut off.
- If the system says the keys are taken, Raven does not try again. The menu marks the choice "in use by another app". Picking a taken one from the menu shows a message. The first start shows one notification: either which keys open the bar, or that they were taken.
- Only one shortcut is registered at a time. It is removed when you change it, turn it off, or quit.
- Raven registers that one combination and nothing else. It does not listen to the keyboard. Keys reach the bar only while its window has focus.

**The bar leaves nothing behind.**

- The window is made the first time it is opened, and then kept hidden. It hides when it loses focus, when you press Escape on an empty box, and after an action. Losing focus empties the box. Search results are not kept in the query cache.
- It is not in the taskbar or the window switcher on Windows (a tool window), can't be resized or moved, and opens on the screen the pointer is on.
- It does not keep the app alive. When the main window really closes, the bar window is destroyed, so "keep running" off still quits the app. While quitting, the bar can't be opened.
- When the local server restarts, the bar window is thrown away and made again on the next open.

**What Enter does never changes under your finger.**

- Search results arrive after you stop typing. They are added to the list, and the highlighted row stays where it was.
- Results found for other text are not shown under new text. They stay only while you type more of the same word.

## Consequences

- A new kind of bar action needs three things: a shape in `BarAction`, a case in `parseBarAction` with tests for bad input, and a path through `openPath` or a handoff like Ask's. Do not add a shape that carries a path.
- The bar works for the active mailbox only. To use another one, switch in the main window first.
- The search is the Inbox search the mail list uses, so it has the same reach: one folder.
- The first open loads the page and takes a moment. Later opens are instant, at the cost of one hidden window.
- On macOS, showing the bar brings Raven to the front, and that can raise the main window too. A panel-type window would avoid it. It was not done because it could not be tried on a Mac.
- On Linux under Wayland, Electron's system-wide shortcuts depend on the desktop's shortcuts portal. Raven does not turn that on, and it was not tried. "Open the Raven bar" in the tray menu does not depend on it.
- `RAVEN_BAR_PIN=1` (dev and preview only) opens the bar at start and keeps it open, so it can be looked at with DevTools.
