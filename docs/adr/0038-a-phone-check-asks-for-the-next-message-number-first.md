# 0038. A phone's mail check asks for the next message number first

- **Status:** Accepted
- **Date:** 2026-12-23
- **Applies to:** `lib/mail/imap.ts` (`listArrivals`), `app/api/mail/arrivals/route.ts`, `lib/mail/imap-arrivals.test.ts`, `test/api/arrivals-imap.test.ts`

## Context

The Android app checks each mailbox about every 15 minutes while it is closed (see [0037](0037-the-android-app-is-a-thin-shell-that-asks-the-server-for-new-mail.md)). That is about 96 checks a day for one mailbox, and nearly all of them find nothing.

The first version of `/api/mail/arrivals` read the newest 10 messages each time, with a text preview for each one. The notice needs neither when there is no new mail. Hosted servers pay for the time a request is open, so this cost grows with every phone.

It also had a hole. With an empty Inbox there was no message to take a starting point from. The next mail to arrive then became the starting point, and nobody was told about it.

## Decision

- **Ask before reading.** When a folder opens, the mail server says which number (UID) the next message will get. If that is exactly one more than the last mail the phone knows about, nothing came in. The check ends there and reads no message.
- **The same number helps to set the starting point.** It exists for an empty Inbox too, so the first mail after that is announced. The one exception is a mailbox that never had any mail: its first mail becomes the starting point. The number also stays correct when the newest mail is moved away, so a tidy Inbox does not cost a full read each time.
- **The first check always looks at the mail.** The starting point is the higher of two numbers: the last one the server gave out, and the newest message really seen. If the server's number alone were stored, a server whose number is stuck would match itself at every later check, and the phone would stay silent for good.
- **Only an exact match takes the short way.** A number that is missing, or lower than the phone's, means the folder was renumbered or the server is wrong. Then the newest 10 messages are read as before, so mail on a server that says a number that is too low is still announced.
- **Previews only when they decide something.** A preview helps to tell a newsletter from a personal mail. It is read only when the user switched some kinds of mail off, and only for the new messages.
- **The limit of 12 checks a minute stays in memory.** Each copy of the server counts alone, so a mailbox can get past it when several copies run. That is accepted. The call needs that mailbox's own sign-in, and it only reaches that mailbox's own mail server. A shared counter would add a database write to every check.

Measured on 2026-12-23 against a small test mail server with 40 ms of delay for each command, through the real `imapflow`, 22 rounds of each in turn:

| Check | Commands | Bytes from the mail server | Median time |
|---|---|---|---|
| Nothing new, before | 9 | 21,731 | 378 ms |
| Nothing new, now | 7 | 374 | 295 ms |
| One new mail, before | 9 | 21,731 | 383 ms |
| One new mail, now | 8 | 5,950 | 325 ms |
| One new mail with some kinds off, now | 9 | 7,538 | 369 ms |

The time saved is two round trips to the mail server. The bytes saved are nearly all of them.

## Consequences

- A server whose next number is stuck too high gets no notices: the phone takes that number as its starting point, and every new mail is below it. Such a server breaks the IMAP standard. The first version of the route did announce its mail.
- Most of what is left is signing in to the mail server. Keeping connections open between checks would save that, but it means holding a mail password in memory for a user who is away. Raven does not do that.
- A phone never retries at once. When a check fails, it waits for the next round, so a server in trouble is not hit harder.
- The page tells the phone how often to check (`ANDROID_CHECK_MINUTES` in `lib/android/bridge.ts`, sent with `watch`). If the load gets too high, raise it there. Phones follow the next time Raven is opened, without a new app.
- The page's own check in `hooks/use-new-mail.ts` still reads the newest 10 messages. It needs them to see which mail was read elsewhere.
