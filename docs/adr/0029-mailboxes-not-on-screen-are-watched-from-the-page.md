# 0029. Mailboxes that are not on screen are watched from the page

- **Status:** Accepted
- **Date:** 2026-12-04
- **Applies to:** `components/mail/other-mailboxes.tsx`, `lib/mail/other-mail.ts`, `components/mail/new-mail-banner.tsx`, `components/providers/account-provider.tsx`, `components/shell/account-menu.tsx`, `components/shell/desktop-open.tsx`, `desktop/bridge.ts`, `hooks/use-mail.ts`, `hooks/use-sign-out.ts`

## Context

[0028](0028-the-tab-picks-its-mailbox-and-state-is-bound-to-it.md) let a tab switch between signed-in mailboxes. Only the mailbox on screen was checked for new mail. So:

- Mail for another mailbox was seen only after a switch.
- Rules ran on new mail only for the mailbox on screen.
- A mailbox that was not opened for 14 days was signed out by its cookie's age.

The goal is that a person with a personal and a work mailbox sees new mail for both, in the page and from the desktop app, whichever one is open.

## Decision

- **One watcher per mailbox that is not on screen.** `OtherMailboxes` sits next to `AccountScope`, outside the open mailbox's tree. It mounts one `OtherMailbox` per other mailbox, each inside that mailbox's own `AccountProvider`.
- **It is the same watch as the open mailbox's.** `useNewMail`, the rules run, the blocked senders and the kinds filter all take their mailbox from `useAccount()`. Inside another mailbox's provider they work for that mailbox, so there is no second code path.
- **It uses the same query key as when that mailbox is on screen.** After a switch, the new watcher starts from the list the old one left. Mail is not announced twice, and mail that came between the last check and the switch is still announced.
- **It checks at the pace of the Sync setting:** 20 s, 60 s or 5 minutes. Each check is one small Inbox request per mailbox. The limit of 4 IMAP connections ([0005](0005-imap-connection-budget.md)) is per mailbox, so the watchers do not take from each other.
- **News goes through a small store, `lib/mail/other-mail.ts`.** It keeps two numbers per mailbox.
  - `unread`: the Inbox unread count, from the folder list.
  - `fresh`: how much new mail came in since that mailbox was last on screen. Binding the mailbox clears it.
- **The pop-up names the mailbox.** A click switches to it, then opens the message. `switchTo(account, then)` clears the address through nuqs, waits for that write, and only then pushes the link. A push made before the write could be undone by it.
- **The account menu shows the unread count on each other mailbox's row.** The dot on the menu button means new mail, not unread mail. Most inboxes always have unread mail, and a dot that is always on says nothing.
- **Desktop notices carry their mailbox when more than one is signed in,** also for the mailbox on screen. With Raven in the tray you cannot see which one is open.
  - The page sends the mailbox key and its address with the items.
  - The desktop app checks the key's shape and makes the address one line. A mailbox that is not well formed drops the whole notice.
  - The address is the last line of the notice. The link gets `acct=<key>`.
  - The page takes `acct` out of the link, switches, then opens the rest (`lib/account-link.ts`). If the link is loaded as a new page, the provider reads `acct` when it mounts. A mailbox that is no longer signed in opens nothing.
- **A mailbox that is not on screen never sends the page to sign-in.** When its request gets 401, the watcher asks the server for the list of mailboxes again. The mailbox on screen still goes to `/login`, as before.
- **Signing out of one mailbox stops its watch first.** It stays stopped until the list of mailboxes no longer has it. Without this, the mailbox would be watched in the moment between the switch and the new list, and its requests would get 401.
- **Signing out of all no longer clears the tab's pick before the page leaves.** Clearing it made the page show the server's default mailbox for a moment, with its requests. Session storage is still cleared, so the next sign-in starts clean.

## Consequences

- Every signed-in mailbox makes requests while Raven is open, so each cookie is renewed ([0022](0022-session-cookie-renews-while-used.md)). The limit in 0028, a mailbox signed out alone after 14 days, is gone as long as Raven itself is used.
- Rules now run on new mail in every signed-in mailbox, not only the one on screen.
- Requests grow with the number of mailboxes: 5 mailboxes on the 20 s setting make 15 Inbox requests a minute. The watchers also load the folder list, the rules and the blocked senders once per mailbox.
- On the web, checks stop while the tab is hidden, the same as for the open mailbox. The desktop app keeps checking. System notices on the web are a later step.
- The kinds filter uses Jev's deeper sort only for a mailbox that has been opened in this session. For the others it uses the quick sort.
- The pop-up holds mail from all mailboxes in one stack. Its buttons act on the newest one.
- New code that runs for a mailbox that is not on screen must take the mailbox from `useAccount()`. It must not read module state that is bound to the open mailbox ([0028](0028-the-tab-picks-its-mailbox-and-state-is-bound-to-it.md)).
