# 0039. Deleting the saved data of a mailbox also signs it out

- **Status:** Accepted
- **Date:** 2026-12-23
- **Applies to:** `lib/saved-data/`, `app/api/account/data/route.ts`, `hooks/use-saved-data.ts`, `components/settings/delete-data-row.tsx`, `lib/overview-board/state.ts`, `lib/tour/state.ts`

## Context

Nine tables hold rows for a mailbox, each under its account key. Until now a user could delete rules, blocked senders, reminders and connections one by one. The activity list, the Overview board and the tour place had no delete at all.

Deleting the rows is not enough. The Overview board and the tour keep a copy on the device, and the page treats that copy as the source of truth. When the database has no row, `reconcile` sends the device's copy up again, on the next focus or page load. A user who stayed signed in would find rows in the database seconds after deleting them.

## Decision

- **One transaction over a list of tables.** `ACCOUNT_TABLES` in `lib/saved-data/service.ts` names them. On Neon this is one batch, which runs as a transaction. A test reads the schema and fails when a table has an `account_key` and is not in the list.
- **The mailbox is signed out after the delete.** Before the request, the hook stops the board and tour sync of this tab, so no pending save can land behind the delete. After it, the two device copies are removed. If the request fails, both syncs start again, the copies stay and nobody is signed out.
- **If only the sign-out fails, the message says that the data is gone.** `logoutAction` ends in a redirect, which reaches the page as a thrown error. `unstable_rethrow` hands it back to Next, so that it is not shown as a failure.
- **Scheduled mail goes too, also a row that is being sent.** Send later exists only in the desktop app. The dialog shows how many waiting and held mails will be cancelled. A row in `sending` can't be called back: the mail server may have the mail already. Leaving that row alone would be worse, because a failed send moves it back to `waiting`, and it could go out later. With the row gone, every later step of `sendOne` finds nothing and stops. The user is told that this mail may still go out, and to look in Sent.
- **The deletion is not logged.** A line in the activity list would be a new row.
- **Mail in its Undo time follows the sign-out that is used.** With several mailboxes, signing one out sends waiting mail first. The hook does that before the delete, because a sent mail can create a reminder row. The dialog says so when a mail is waiting, since that mail is gone even if the delete then fails. With one mailbox nothing changes.

## Consequences

- On a hosted Raven, another device that is signed in to the mailbox still has its copies of the board and the tour, and saves them again. The dialog and the privacy page say so. Preventing it would need a row that records the deletion, which is what the user asked not to have.
- A request that was already on its way when the user confirmed (a check in Integrations, a save of the board) can still write one row after the delete. The same goes for a mail that was being sent with "Remind me if no reply": `remindAfterSend` saves the reminder once the mail is out.
- A rules run in another tab stops with an error when its rule is gone, because `rule_events` refers to `mail_rules`.
- A hosted database keeps old rows in the history of the database company, for as long as that company keeps it.
- On the desktop the old rows can stay for much longer. `lib/db/local.ts` copies the database to `db.backups` only before a migration, and removes a copy only when there are more than three. So a copy can stay for many months, or for good when Raven is not updated any more. The copies hold every mailbox on that computer, so one mailbox can't be removed from them. The dialog and the privacy page name the folder, and the user can delete it.
- Going back to such a copy, when the database won't open, brings the deleted rows back. That includes scheduled mail: a mail that is due later than the restore, or less than an hour before it, would then be sent (`dueNow` in `lib/scheduled/when.ts`). "They will not be sent" has this one exception. The dialog leaves it out, because it needs a broken database and a choice by the user. The privacy page has it.
- Going back to a copy and "Start fresh" both put the old database aside as `db.broken-<time>`, and Raven never deletes that folder.
- A new table with an `account_key` must be added to `ACCOUNT_TABLES`, and its line to the dialog and the privacy page.
