# 0041. A send is asked once, and a lost answer is its own result

- **Status:** Accepted
- **Date:** 2026-12-24
- **Applies to:** `app/api/mail/send/route.ts`, `lib/mail/post-send.ts`, `lib/mail/send-once.ts`, `lib/mail/smtp.ts`, `lib/mail/pending-send.ts`, `hooks/use-undo-send.ts`, `lib/store/compose.ts`

## Context

A mail went out twice when the connection dropped while the server was answering. The user pressed Send once and saw "Message sent" once. The other person got two mails with two different Message-IDs.

Two layers repeat a request on their own:

- **Next.** Raven runs with `experimental.useOffline`. With it, Next repeats a Server Action whenever its fetch fails. Next takes a failed fetch to mean that the request never reached the server. That is wrong when only the answer was lost.
- **The browser.** When a connection that was already in use closes before the first byte of an answer, Chrome and Firefox send the request again on another one, also for a POST. The page sees one `fetch`. In our trials Chrome sent it up to 6 times and Firefox 10 times. WebKit, Safari's engine, sent it once.

So the page can't promise that a send is asked once. The server has to.

## Decision

- **Send is a route, `POST /api/mail/send`, not a Server Action.** Next doesn't repeat it. The page calls `fetch` once (`post-send.ts`), with no retry around it.
- **The server uses each send id once** (`send-once.ts`). The page makes one id per send, the same one Cancel names. A second request with a known id gets the answer of the first, or waits for it. An answer is kept for ten minutes, and a send that still runs is never forgotten.
- **The server starts its answer before it sends the mail.** Once the login, the size and the draft are checked, the route sends the headers and one space. JSON may start with a space. From then on no browser repeats the request: a dropped line is a broken answer. In our trials the first byte left after 5 to 172 ms, and the mail server needed 8 to 21 seconds. `no-transform` asks compression to stay away, so nothing holds the first byte back. `after()` keeps the server at work until the send is done, also when the page is gone.
- **A send has four results:** sent, cancelled, not sent, and "may have been sent".
  - The status is sent before the result is known, so the result is in the `code` of the body.
  - Not sent: `not_sent` (the mail server said no, or the sign-in there failed), or a 4xx. A 4xx comes before the first byte, when Raven refuses the request itself.
  - May have been sent: the fetch failed, the answer is broken, or it is a 5xx. The server also says `unsure` when the mail server had the whole message and then went silent. `sendRaw` knows this, because it hands the message over in slices. Before the last slice, a dropped line is a plain "not sent".
- **"May have been sent" is never repeated by Raven.** The message goes back to compose, and the notice stays until it is closed. It asks the user to check Sent first. A tab that closed mid-send says the same on the next load. For that, the stored record stays five seconds longer than the notice. Firefox and WebKit still run the page's code while the page goes away: the fetch fails, and the notice shows on a page that is about to vanish. Without the five seconds, that code would delete the record too, and the next load would show a plain unsent draft. When the next page loads slowly, the old one can live longer than that. So after `beforeunload` the record stays for up to a minute. A page where the user chose to stay forgets it then.
- **Sent again unchanged, it keeps its Message-ID.** The Message-ID is made from the send id. Compose remembers the id of the first try (`resendOf`) and sends it along, so both copies are the same message for the mail servers, and some of them drop the second. Any edit clears it. A changed mail with the old Message-ID could be dropped as a copy of the first one, and the other person would never see the change.
- **Offline, the page waits before it asks.** On the web, a send that starts while the page knows it is offline waits for the connection. The browser's "online" event is not enough: in a trial, a request made right after it still failed. So the page knocks first, with a `HEAD` request on the same address once a second. Any answer below 500 means the server is there (a healthy one says 405), and then the send goes. A knock does nothing, so it can be repeated. Cancel works without the server while the page waits. The desktop app doesn't wait: its server is on the same computer.
- **The route checks what a Server Action checks.** `route` refuses a request from another site. `readJson` takes only `application/json`, which a plain form on another site can't send. `requireApiSession` checks the login of the named mailbox before the body is read. The draft goes through the same `draftSchema`. The size limit is the one of [0015](0015-smtp-sending-and-size-limits.md).
- **The Message-ID that Raven reports is the one in the mail.** The mail library returns one that it made up, because it doesn't read the finished message. Reminders were saved with that one, so they never found a reply.

## Consequences

- Never put a job that must not run twice into a Server Action. Either make it a route with an id that counts once, or let the page make the id and let the database refuse the second row, as Send later does ([0036](0036-a-scheduled-mail-waits-on-this-computer-and-is-never-sent-twice-on-its-own.md)).
- The known ids live in the memory of one server process. The desktop app and a single server always have one. On a host with several instances, a repeated request can reach another one, and the mail then goes twice, with the same Message-ID. Since the answer starts early, this needs a connection that breaks in the short moment before the first byte. Closing the rest needs a shared store, and Raven has to work without a database.
- The times above were measured with `next start` over HTTP/1.1. On the live site on Vercel, over HTTP/2, one test send had its headers after 1.5 seconds, the first byte alone after 1.7 seconds, and its end after 7.1 seconds. So the answer does start early there and compression doesn't hold it back, but the moment before the first byte is longer than on a single server.
- A mail that went out can now show as "may have been sent" where a repeated request would have brought the true answer. We take that: the notice is honest, and a second mail can't be taken back.
- "May have been sent" also shows when the request never reached the server but the page didn't know it was offline. That is a false alarm, on the safe side.
- Saving a draft is still a Server Action. A repeated save leaves one extra draft and loses nothing.
- Reminders set from compose before this change keep the wrong id.
