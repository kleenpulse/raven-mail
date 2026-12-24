# 0012. Sends and mail actions wait out an undo window

- **Status:** Accepted
- **Date:** 2026-11-27
- **Applies to:** `lib/mail/pending-send.ts`, `lib/mail/deferred-actions.ts`, `lib/mail/deferred-actions.test.ts`, `hooks/use-undo-send.ts`, `lib/mail/send-cancel.ts`, `lib/mail/post-send.ts`, `lib/mail/smtp.ts`, `app/api/mail/send/cancel/route.ts`

## Context

People want to undo a send or an archive for a few seconds. IMAP and SMTP can't take an action back, so the only real undo is to wait before acting. Tabs close, and pages get hidden on mobile.

## Decision

- **Undo send** (`pending-send.ts`): the queue owns timing only. The caller saves each entry and shows the countdown.
  - Because entries are saved, a tab that closes before its send finished brings the message back unsent on the next load. A record whose lock nobody holds belongs to such a tab. The newest one comes back, and the rest stay (live tabs' records, and older orphans for the next load).
  - `pending()` counts sends that are waiting or on the wire. While it is above zero, leaving the page would lose or cut one off, so `hooks/use-undo-send.ts` guards `beforeunload`.
- **Undo for archive, trash, move to Inbox and delete forever** (`deferred-actions.ts`): rows leave every cached list of the folder at once. The server call runs when the window ends, or right away when the page is hidden. On `pagehide` everything commits at once, because the request must outlive the page. Undo puts rows back at their old index, in ascending order, so each lands where it was.
- **Cancel while sending** (added 2026-12-20): the undo window ends when the send starts, but the mail server has not taken the message yet. The "Sending…" toast keeps a Cancel button for that time.
  - Each send carries its queue id. Cancel posts that id to `POST /api/mail/send/cancel`. It is a route, not a Server Action, because the browser runs Server Actions one at a time and the cancel would wait behind the send it wants to stop. (Since [0041](0041-a-send-is-asked-once-and-a-lost-answer-is-its-own-result.md) the send is a route too.)
  - `lib/mail/send-cancel.ts` keeps one abort signal per mailbox and id on `globalThis`, because a route and an action can be built as two copies of the same module. A cancel that arrives before its send waits for it, for five minutes.
  - `sendRaw` feeds the message to the SMTP connection in slices and holds back the last 512 bytes. A cancel before that last slice ends the connection without the end-of-data line, so the server drops the message. After the last slice is handed over, a cancel does nothing.
  - Only the send itself says what happened. It answers "cancelled" or "sent", and the toast shows that. If its answer never comes, the toast says that the message may have been sent ([0041](0041-a-send-is-asked-once-and-a-lost-answer-is-its-own-result.md)). The cancel request is only a signal and its answer is not used.
  - Scheduled sends pass no signal and are sent as before.
- Both modules are framework-free, so the timing and cache logic can be tested directly. Tests drain any pending batch, because a batch left pending would commit into the next test.

## Consequences

An action is not on the server until its window ends. Code that reads the server right after an action has to allow for that.

The cancel signals live in the memory of one server process. The desktop app and a single server always have one process. On a host that runs several instances, a cancel can reach an instance that does not hold the send. Then the message goes and the toast says it was sent. A cancelled send is never reported as sent, and a sent one is never reported as cancelled.
