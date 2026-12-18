# 0032. A triage run stages every move and applies them once

- **Status:** Accepted
- **Date:** 2026-12-18
- **Applies to:** `lib/triage/run.ts`, `components/triage/triage-run.tsx`, `components/triage/run-store.ts`

## Context

A triage run shows one Inbox email at a time on a full screen. Raven has already picked a move for it. One key takes the pick, another key changes it, and the run ends on a summary: how many emails, how long it took.

A run is fast on purpose. Fast keys are also how mail gets archived or trashed by mistake. Each choice below keeps the speed and takes the risk out.

## Decision

**Nothing changes during the run.**

- Each key only records a move for that email. The mail server hears nothing until you press Apply on the summary.
- So Back is free. It takes the last move away and shows that email again. No undo call is needed, because nothing was sent.
- Closing the tab, or "Drop them" on the summary, loses the choices and changes no mail.
- The summary is the one confirm step. It shows the counts, names each sender you asked to unsubscribe from, and says what can be undone.

**Raven never picks Trash or Unsubscribe.**

- `proposeMove` can only return Archive, Keep or Reply later. A test walks every mix of inputs to hold this.
- Mail from a person is never picked for Archive. It is Keep, or Reply later when it looks like it needs a reply. Starred or urgent mail is Keep.
- Archive is picked only for promotions, newsletters, social mail, receipts and automated updates.
- The pick comes from Deep triage when it has seen the email, and from the free keyword rules when it has not. A run does not start Deep triage by itself. Results that arrive in the middle of a run could change a pick under your finger.

**What each move does at Apply.**

- Archive and Trash go through the deferred queue (see [0012](0012-undo-windows-for-send-and-mail-actions.md)), one batch each, so each has one Undo.
- Keep marks the email as read. Without that, the next run would show it again.
- Reply later stars the newest message and marks the conversation as read.
- Read and star only touch rows that did not have the flag, checked against the cached lists at Apply (`needsFlag`). Their Undo toast puts back those rows and no others.
- A move reaches every message of a conversation, as a move in the list does.

**Unsubscribe is one-click only, and it is the one move with no undo.**

- The key and the button show only when the open message has `List-Unsubscribe-Post: List-Unsubscribe=One-Click` and an https target (RFC 8058).
- The request goes through `/api/mail/unsubscribe`. The server reads the headers again from the message, so the page can't aim the request.
- There is no fallback. A mailto target or a plain web page is never used by the run.
- At Apply the unsubscribe requests go first. An email is archived only if its sender accepted. A refused one stays in the Inbox and a toast names the sender.

**Keys.**

- A held key does nothing (`e.repeat`).
- A new card ignores keys for 200 ms.
- Enter is both "take the pick" and "Apply", so the summary waits before it listens. It waits 600 ms when you opened it with Escape, and 1.5 s when it opened because the last card was done. Each early Enter starts the wait again. So a steady row of Enter presses through the last card never applies the run. You have to stop, then press.
- Enter and Space take the pick only when focus is not on a button or link. On a button they press that button.
- Escape never loses work. With no moves it closes the run. With moves it shows the summary. On the summary it goes back to the run.
- The email body can't take focus from a click, so the keys keep working. To follow a link, open the email in Mail.

**The queue is fixed when the run starts.**

- It holds the Inbox conversations that are loaded, unread first, then newest first, 50 at most (`RUN_LIMIT`).
- New mail that arrives during the run is not added. Each card stays in its place, so Back always finds it.
- The run belongs to the mailbox it started in. A switch to another mailbox closes it, and nothing is sent.

## Consequences

- A run covers the first page of the Inbox. A second run takes the next emails.
- There is no "remind me" move. Reminders watch sent mail for a reply and need the database.
- There is no reply inside the run. Reply later is a star, and you answer after the run.
- A new move needs a key in `MOVE_KEY`, a case in `planRun`, and a line in the summary about undo.
- The pick is right about as often as the triage labels are. The summary shows how often you took it, so the number is honest.
