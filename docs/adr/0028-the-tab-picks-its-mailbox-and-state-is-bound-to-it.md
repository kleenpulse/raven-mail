# 0028. The tab picks its mailbox, and mailbox state is bound to it

- **Status:** Accepted
- **Date:** 2026-12-04
- **Applies to:** `components/providers/account-provider.tsx`, `lib/account-pick.ts`, `lib/account-bind.ts`, `lib/store/compose.ts`, `hooks/use-undo-send.ts`, `hooks/use-deferred-mail-action.ts`, `lib/actions/auth.ts`, `app/login/page.tsx`

## Context

[0027](0027-one-cookie-per-mailbox-and-requests-name-theirs.md) gave each mailbox its own cookie and made every request name its mailbox. Nothing could add a second mailbox or switch yet. This is that part.

Three things shaped it.

- A switch must feel instant. The other mailbox's mail is often already in the page's cache. A page reload would throw that away.
- Two tabs can show two mailboxes, and each must stay on its own.
- A lot of state lives in modules, outside React: the message in compose, the Ask history, the archive and trash actions waiting out their undo window, the sends waiting out theirs. After a switch, none of it may act in the other mailbox. The worst case is a message sent from the wrong address.

## Decision

- **The server hands the page every signed-in mailbox, and the tab picks one.** The layout passes a list: key, address, name and engine state. Never a password or a key. A switch is a change of state in the page. It waits for no request.
- **The tab's pick lives in `lib/account-pick.ts` and in `sessionStorage`.** So it survives a visit to the add-mailbox page and a reload. `em_active` is only where a new tab starts. A switch writes it through `POST /api/account/active` and does not wait for the answer. It is a route and not a server action, because an action that sets a cookie makes Next render the page again from the server.
- **A render from the server never moves a tab.** If another tab switches, this tab stays where it is. It falls back to the server's pointer only when its own mailbox is no longer signed in.
- **Everything under the mailbox is mounted again.** `AccountScope` keys the workspace by the mailbox key. Screen state starts fresh, and no screen has to remember to reset itself.
- **Module state is bound to a mailbox.** `lib/account-bind.ts` holds the bound key. A module that keeps mailbox state registers with `onAccountBind`. The switch calls `bindAccount` before React renders the new mailbox, so no screen renders with another mailbox's stores. `AccountScope` renders nothing for a key that is not bound yet, binds it, then renders.
  - **Compose** parks the message, files included, in memory per mailbox, and saves it under its own storage name. Coming back shows it as it was left.
  - **Ask history** is saved under its own storage name per mailbox.
  - **Archive, trash and move:** each waiting action carries its mailbox. A switch commits them all at once, so an Undo toast can never act on the other mailbox's screen. They commit the ordinary way, not with `keepalive`, because the page is staying.
  - **Sends:** each waiting send carries its mailbox, its address and its Drafts folder. A switch does not send it early, so Undo still works. If it is undone or fails after a switch, the message goes into its own mailbox's compose, and the toast offers to go there.
- **The mailbox's part of the address is cleared through nuqs, in the same tick as the switch.** The folder, the open message and the search live in the address. nuqs keeps its own copy of the last value it wrote. Cleaning the address with `history.replaceState` left that copy alone, and the new mailbox opened the old mailbox's message number. A browser test found it. So the provider clears those keys with `useQueryStates`, which resets the copy too.
- **Device storage that holds mailbox data has the mailbox key in its name** (`accountStorageKey`): compose, the compose autosave, Ask history, dismissed brief items and tour progress. Records of sends in flight carry the key inside. Preview cache keys start with it. Entries saved before this change have no key. The first mailbox bound after the update adopts them, and then they are removed.
- **The saved cache holds every signed-in mailbox.** Its buster names the whole set. When the set changes, the saved copy is dropped, but the mail in memory stays, so adding a mailbox does not make the first one load again.
- **Adding a mailbox is `/login?add`.** `loginAction` applies the rules:
  - At most 5 mailboxes (`MAX_MAILBOXES`). Every request carries every mailbox's cookie, about 670 bytes each.
  - An address that is already signed in through another server is refused. The page's cache is keyed by address, so two mailboxes with one address would share it.
  - Signing in again to a signed-in mailbox keeps its keys and its place in the list.
  - A new mailbox gets the user's own Jev and SubQ keys from the mailbox on screen, or from another one if that one has none. The keys belong to the person, not to the mailbox.
- **Signing out of one mailbox moves the tab first, then removes the cookie.** Before that it commits the waiting moves and sends the waiting sends, while their mailbox is still signed in.
- **The shortcut is Alt+1 to Alt+9.** Browsers keep Ctrl and a digit for their own tabs. On a Mac, Option and a digit types a character, so the shortcut is off there while typing.
- **A mailbox added next to another does not open the welcome tour by itself.** It is marked as skipped, so the menu offers to resume it.
- **Compose names the sending address** when more than one mailbox is signed in.

## Consequences

- New module state that belongs to a mailbox must register with `onAccountBind`, or carry its mailbox with it. New device storage that holds mailbox data must use `accountStorageKey`. A new address key that belongs to a mailbox must be added to `MAILBOX_URL` in the provider.
- After a switch, the browser's Back button can go to an address with the other mailbox's folder or message number. Raven then opens that number in the mailbox on screen. That is its own message or "not found", never the other mailbox's mail. Putting the mailbox in the address would fix it. That is a bigger change and is not done.
- A reloaded tab whose mailbox is not the server's pointer paints the pointer's mailbox first, then moves to its own. This only happens with two tabs on two mailboxes.
- A mailbox's cookie is written again only while that mailbox is used ([0022](0022-session-cookie-renews-while-used.md)). A mailbox that is not opened for 14 days is signed out by its cookie's age, even if another one is used every day. Checking mail in the background, the next step, will keep them all fresh.
- The signature and the other settings are kept per device, not per mailbox. Personal and work share one signature for now.
- With more than one mailbox signed in, the welcome tour never starts by itself, also for the first mailbox if it never took it.
- In development, "Continue in dev mode" on the add page signs in `dev2@localhost`, then `dev3@localhost`, up to the cap. All dev mailboxes read the same seeded mail.
