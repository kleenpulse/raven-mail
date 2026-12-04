# 0027. Each mailbox has its own cookie, and every request names its mailbox

- **Status:** Accepted
- **Date:** 2026-12-04
- **Applies to:** `lib/session.ts`, `lib/server/guard.ts`, `lib/account-request.ts`, `lib/actions/`, `hooks/use-mail.ts`, `lib/mail/attachment.ts`

## Context

Raven kept one mailbox in one sealed cookie, `em_session`. To use a personal and a work mailbox you had to sign out of one and into the other.

Two things shaped the fix.

- Mailbox passwords live only in sealed cookies, never in a database. The sign-in page says so. More mailboxes must not change that.
- A browser can have Raven open in two tabs. Once you can switch mailbox, the two tabs can show different ones. The page's cache is keyed per mailbox. If the server chose the mailbox from one shared "current" setting, a switch in tab B would make tab A store mailbox B's mail under mailbox A's keys. That is one person's work mail showing up in their personal view, and it would look like a random bug.

## Decision

- **One cookie per mailbox.** Each signed-in mailbox is sealed in its own cookie, `em_acct_<key>`. The key is `sessionKey`: 22 characters, a hash of the email and the IMAP host. One mailbox with both of the user's own keys is about 670 bytes, so one cookie each stays far under a browser's limit of about 4 KB per cookie. One big cookie would have run out near five mailboxes.
- **The name must match what is inside.** A cookie counts only when its name is the key of the mailbox sealed in it. A cookie copied under another mailbox's name is ignored.
- **`em_active` is only a pointer.** It holds the key of the mailbox that pages render for. If it is missing or points at a mailbox that is gone, the oldest sign-in is used, and the next write repairs it. Mailboxes are listed by sign-in time, not by the order the browser sends cookies.
- **Every API request names its mailbox.** The page sends the key in the `x-raven-account` header (`withAccount`). The server looks up that mailbox's cookie. It never picks from the pointer for an API call.
- **Server actions take the key as their first argument.** An action can't carry a custom header.
- **Links use `?acct=`.** A download link or an image can't send a header. Only the attachment route reads the query, by passing its request to `requireApiSession`. The header wins when both are there.
- **No name is served only when there is nothing to guess.** With one mailbox signed in, a request that names none gets that mailbox. With two or more it gets `400 account_required`. A key that isn't signed in gets `401`, never another mailbox. Something that isn't a key gets `400 bad_account`.
- **The old cookie moves over by itself.** `em_session` is still read as a mailbox. The first API call renews it, which writes the new cookie and deletes the old one. Nobody is signed out by the update.
- **Renewal is per mailbox.** The rule from [0022](0022-session-cookie-renews-while-used.md) is unchanged: a mailbox's cookie is written again once it is a day old. Using one mailbox does not renew the others. The pointer is written again when its own mailbox renews.
- **`requireSession` moved out of the actions file.** It lived in `lib/actions/auth.ts`, a `"use server"` file. Every export of such a file is an action a browser can call, and this one returns the whole session, password included. It now lives in `lib/server/guard.ts`.

## Consequences

- Any new request from the page must name its mailbox: use `getJson`, `sendJson`, `postJson`, or `withAccount` on a plain `fetch`. A request that forgets works with one mailbox and fails with `400` when two are signed in. So test new requests with two mailboxes.
- Every request carries every mailbox's cookie, about 670 bytes each. Nothing caps the number yet, because nothing can add a second mailbox yet. The add-mailbox flow must set a cap. Five is the plan.
- Sign out still clears every mailbox. Signing out of one is a later change.
- Requests use the key, but the page's cache keys still use the email. Both come from the same `useAccount()` value. Don't mix one mailbox's email with another's key.
- The queue for archive, trash and move uses the mailbox on screen when it commits. Before switching exists, it must either commit on a switch or remember the mailbox each action was made in. A send waiting out its undo window already remembers its own.
- A build from before this change reads only `em_session`. Going back to one signs you out.
- A cookie with no stamp or an old name is renewed on its first API call, as in 0022. Loading a page alone does not move it.
