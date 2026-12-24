# 0036. A scheduled mail waits on this computer, and is never sent twice on its own

- **Status:** Accepted
- **Date:** 2026-12-20
- **Applies to:** `lib/scheduled/`, `lib/mail/deliver.ts`, `lib/actions/scheduled.ts`, `app/api/scheduled/route.ts`, `hooks/use-scheduled.ts`, `components/mail/send-later.tsx`, `components/mail/scheduled-dialog.tsx`

## Context

Compose in the desktop app has a clock next to Send. It schedules a message for a later time.

Raven has no server of its own that holds mail passwords. The password of a mailbox lives in an encrypted cookie, so the server can only reach the mail server while a page is open and asks it to. That shapes the whole feature. Two failures matter more than all others: a mail that goes out twice, and a mail that never goes out while the user thinks it did.

## Decision

**Desktop only. The web app has no Send later.**

- On the web, a scheduled mail would only go while a browser tab is open, and the whole mail would sit in the shared database. So the web build has no button, the server action refuses, and every `/api/scheduled` route answers 404. The gate is `RAVEN_DESKTOP_BUILD`, the same flag the local database uses.
- The compose menu, the time dialog and the list all say it in plain words: Raven sends the mail from this computer, so Raven must be running at that time. Closing the window is fine while Raven stays in the tray.

**Where the mail waits.**

- The whole mail (recipients, Bcc, body, files) is one row in `scheduled_sends`, in the desktop app's local database (PGlite, in Raven's data folder). It is not saved in Drafts on the mail server, so other devices do not see it and cannot change it under Raven.
- The row has two sealed parts, both AES-256-GCM with a key made from the app secret: a small summary (subject, recipient names, file count, compose mode, Message-ID) and the body. Each is bound to the mailbox key and the row id, and the body is bound with a different tag, so a part copied to another row or mailbox does not open. The list query never reads the body column.
- Rows belong to one mailbox (`tenantKey`). Every read and write is fenced by it. The send uses the session of the request, and that request can only reach rows of its own mailbox. So a mail is never sent from another account.
- Signing out does not delete the rows and does not send them. The sign-out notice says how many are left behind. After the next sign-in to that mailbox they are in the list again, as late if their time has passed.
- At most 50 scheduled mails per mailbox.
- The page makes the row id (added 2026-12-24). Next repeats a Server Action when its answer is lost ([0041](0041-a-send-is-asked-once-and-a-lost-answer-is-its-own-result.md)), so the same request can come twice. The second one finds the row and returns it: one scheduled mail, and a true "Scheduled". This check comes before the limit of 50, or the last free place would look like a full list the second time.
- Nothing about a scheduled mail is logged. The list is kept in page memory only: `scheduled` is not in the set of queries that `lib/query-persist.ts` saves to IndexedDB.

**Who sends it.**

- The page does. `useScheduledRunner` runs once for the open mailbox and once for each other signed-in mailbox. It checks every 30 seconds, and when the window gets focus, becomes visible or comes back online. It calls `POST /api/scheduled` only when the list holds a mail whose time has come or one that is mid-send. It never runs two calls at once, and it removes its timer and listeners when it unmounts.
- Nothing in `desktop/` changed. A hidden window still runs its timers, at worst about a minute late.
- The time is stored as an absolute instant (`timestamptz`). The client sends an ISO time with an offset; a time with no offset is refused. Presets are built with calendar steps (`date-fns`), so "tomorrow at 9" is 9 on the wall clock across a daylight-saving change. Labels show the zone of this computer, by name.

**Sent at most once on its own.**

The order of steps in `sendOne` (`lib/scheduled/service.ts`):

1. **Connect first.** `verifySmtp` signs in to the mail server and hands over nothing. If it fails, the mail was not sent for sure. A wrong password holds the mail. Anything else marks it "can't reach the mail server" and it is tried again two minutes later.
2. **Claim.** One SQL `UPDATE ... WHERE status = 'waiting' AND due_at <= now ... RETURNING` moves the row to `sending`. Only the caller that gets the row back goes on. Two windows, two runs or two processes cannot both claim it. A cancel, a delete or a new time works only on `waiting` and `held` rows, so each of them either wins before the claim or is refused.
3. **Send** with the Message-ID that was made when the mail was scheduled, and with the current time as its `Date`.
4. **Write it down first.** As soon as the mail server takes the mail, the row moves to `sent`. Only then come the Sent copy, the `\Answered` flag and the reminder. Then the row is deleted.

What happens when something breaks:

- **The mail server answers no** (`EENVELOPE`, `EMESSAGE`, `EAUTH`): not sent. A 4xx answer is tried again later. Any other answer holds the mail with the reason.
- **The line drops with no answer, or any error Raven does not know**: the mail may have gone. It is held as "may have been sent" and Raven never sends it again by itself. The user sees it and can press Send again, which reuses the same Message-ID.
- **Raven stops between the server taking the mail and the row moving to `sent`**: the row stays `sending`. After five minutes a run looks for the Message-ID in the Sent folder. Found: the row is removed and counted as sent. Not found: it is held as "may have been sent". It is not sent again.
- **Raven stops after `sent`, before the Sent copy is saved**: after five minutes a run looks in Sent, saves the copy only if it is missing (same Message-ID, the real send time as `Date`), and removes the row.
- **The clock moves.** A claim is stamped with the time it was made, not the time its run started, so a slow send earlier in the same run does not make it look old. A claim is stale when it is five minutes away from now in either direction. A mail whose time is ahead again after the clock moved back just waits.

**Never silently lost.**

- A mail up to one hour late still goes, and the notice says how late and why.
- A mail more than one hour late is not sent. It shows as "Not sent. Raven was not running at that time." with Send now, New time, Edit and Delete. An old "see you at today's meeting" mail should not go out the next day without a look.
- Every mail that needs the user gets a notice that stays until it is closed, with a Review button. The rail shows a Scheduled button with a count, and the count turns into the number of unsent mails.
- A row whose summary cannot be opened is still shown, as a message Raven can't read, and can be deleted.

**Edit, cancel, delete.**

- Edit saves the mail to Drafts first, with Bcc and files, then removes the row, then opens that draft in compose. If the row was claimed in between, the new draft copy is removed again and the user is told. A failure part way leaves an extra copy, never no copy.
- Undo on the "Scheduled for" notice is the same step.
- Delete asks twice and removes the mail for good.

**One send path.**

- `lib/mail/deliver.ts` now holds the send itself, moved out of `sendMessageAction` unchanged. Send and Send later both call `deliver`. The scheduled path passes two extras: the fixed Message-ID and a callback for step 4. (Since [0041](0041-a-send-is-asked-once-and-a-lost-answer-is-its-own-result.md) Send is the route `app/api/mail/send/route.ts` and passes both too.) The draft checks moved to `lib/mail/draft-schema.ts` the same way.
- A scheduled mail never enters the undo-send queue (`lib/mail/pending-send.ts`). It is not written to `em-compose-pending`, so `pickOrphan` cannot find it and send it early.
- "Remind me if no reply" is worked out when the mail is sent, so "in 3 days" counts from the send.

## Consequences

- If Raven is not running, nothing is sent. This is stated wherever a time is picked.
- The scheduled mail is on one computer only. If that disk is lost before the time, the mail is lost with it. A mail on the mail server (Drafts) would survive that, but could be changed or deleted from another device, and would need its headers rewritten at send time.
- A mail with files is stored twice encoded, about 1.8 times its size on disk, until it is sent.
- A mail server that drops the line right after taking a mail gives a "may have been sent" notice now and then. That is the price of never sending twice.
- For a server that does not save its own Sent copy, a stop in the short moment between "taken" and "written down" cannot be told apart from a mail that never left. Raven says so and lets the user decide.
- A reminder is saved after the row moves to `sent`. A stop in that moment loses the reminder. It is never set twice.
- A failed Sent copy (not a stop) is not tried again. This is the same as Send today.
- Each send makes two connections to the mail server: one to check, one to send.
- A send that hangs with no data moving is cut by the mail library after ten minutes, and a claim counts as stale after five. In between, a second run can hold that mail as "may have been sent" while the first send is still open. If the send then goes through, the row is marked sent and removed. If it fails, the mail stays held. Nothing is sent twice.
- Some mail servers (Outlook and Exchange, some relays) put their own Message-ID on a mail they take. After a stop mid-send, Raven then cannot find the mail in Sent and says "may have been sent" where another server would give a clear answer. This errs on the safe side.
- Two runs at the same moment on a mail that was sent but has no Sent copy yet can both save one. That is a second copy in Sent, never a second send.
- A held mail shows a notice inside Raven only. There is no system notification for it yet, so a user who never opens the window does not see it.
- Migration `0005_scheduled_sends` adds the table. On the web database it is unused.
