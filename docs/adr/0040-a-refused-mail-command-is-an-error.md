# 0040. A refused mail command is an error

- **Status:** Accepted
- **Date:** 2026-12-24
- **Applies to:** `lib/mail/refused.ts`, `lib/mail/imap.ts` (`moveMessages`, `moveWithUids`, `deleteMessages`, `setFlags`), `lib/actions/mail.ts`, `lib/rules/activity.ts`, `lib/rules/run.ts`, `hooks/use-deferred-mail-action.ts`, `hooks/use-read-on-open.ts`, `lib/mail/imap-refusals.test.ts`, `lib/rules/refused.test.ts`

## Context

imapflow doesn't throw when the server refuses a move, a copy, a delete or a flag. It returns `false`. It returns the same `false` when the connection drops while the command runs, and only writes the reason to its log. Raven ignored that answer.

On a server without the MOVE command, Raven did the steps by hand: copy, mark the original `\Deleted`, expunge. When the copy was refused, for example because the mailbox was full, the other two steps still ran. The mail was gone, and Raven said it had been moved.

## Decision

- **Every answer is checked.** `accepted()` throws for anything that isn't a yes. That includes `undefined`, which imapflow gives when no folder is open: Raven only calls these functions with messages to change, so the work was not done.
- **A dropped connection is not a refusal.** After a refusal the session is still open, so the mail is where it was: `MailRefusedError`. After a drop nobody knows whether the server did the work: `MailInterruptedError`, and the notice says so. `accepted()` tells them apart by the session's `state`. `usable` is not enough, because it stays true for a moment after the server says BYE.
- **After any failure the screen asks the server again.** The rows come back from memory first. Then the old folder, the destination if the screen named one, the folder counts and the Overview load again, as after a success, because an interrupted move may have gone through. The server forgets its own copy of the Overview numbers for the same reason, also after a mail rule tried to act on a mail.
- **Moving is imapflow's job.** Its `messageMove` also works without the MOVE command. It copies, stops if the copy is refused, and only then deletes. Raven has no copy-and-delete of its own.
- **A flag the folder can't keep is an error too.** imapflow drops such a flag without asking the server. A star that looks set and is gone after the next load is worse than a notice.
- **Some failures stay silent on purpose:**
  - The not-junk keywords (ADR 0020).
  - The "answered" mark and the draft clean-up after a send. The mail has already left by then, so a failure there must not look like a failed send.
  - The read mark that Raven sets by itself when a mail is opened. In a read-only shared folder it would fail for every mail, and the user never asked for it.

## Consequences

- The screen puts the messages back in the list and shows the reason. A mail rule records the reason in Recent activity, doesn't count as done, and isn't tried again for that message. An undo that is refused or cut off can be tried again.
- On a server without MOVE, a refused delete after a good copy leaves the mail in both folders. The notice only promises that it is still in the old one.
- imapflow keeps the server's own words out of the answer, so the notice can't say that the mailbox is full.
