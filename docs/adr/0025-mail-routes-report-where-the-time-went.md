# 0025. Mail read routes report where the time went

- **Status:** Accepted
- **Date:** 2026-12-03
- **Applies to:** `lib/server/request-timing.ts`, `lib/server/server-timing.ts`, `lib/mail/imap.ts`, `app/api/mail/folders/route.ts`, `app/api/mail/messages/route.ts`, `app/api/mail/message/route.ts`, `app/api/mail/preload/route.ts`, `app/api/mail/thread/route.ts`

## Context

Every mail request signs in to the mail server again (see [0005](0005-imap-connection-budget.md): 1 to 3 s on Gmail). We knew that from reading the code, but we had no number for a single request. Only the attachment route sent a `Server-Timing` header.

Without numbers we can't tell if a change made mail faster. We also can't tell a slow sign-in from a slow fetch.

The IMAP helpers are called from about 25 places. Passing a timings object through each of them would change every signature.

## Decision

- A route wrapped in `timed(...)` gets a `Server-Timing` header. The browser's Network panel shows it in the request's Timing tab.
- The phases are kept in an `AsyncLocalStorage` for the request. Any code under the route can call `timePhase(name, fn)` or `addTiming(name, ms)`. Outside a timed route these do nothing, so the helpers stay safe to call from actions and background work.
- The phases:
  - `auth`: reading and renewing the session cookie.
  - `wait`: queueing for one of the mailbox's 4 connections.
  - `connect`: the connection and the sign-in, with the one retry.
  - `open`: opening the folder.
  - `list`, `search`, `fetch`, `previews`: the IMAP commands.
  - `parse`: parsing and cleaning a message body.
  - `total`: the whole request. It is always last.
- A phase that runs more than once is added up. A conversation opens two folders, so its `open` is the sum of both.
- `timed` goes outside `route`, so a failed request is timed too. A connect that times out shows as `connect` near 8000 for each try, so near 16000 when both tries time out.
- No `Timing-Allow-Origin` is sent, so only Raven's own pages can read the header. A request with no session gets `auth` and `total` only, which a caller could measure with a clock anyway.

## Consequences

- A new IMAP step that can be slow should be wrapped in `timePhase`. If it isn't, its time is only in `total`.
- `total` minus the other phases is the work with no mark: building the JSON, and in preload the wait for its own one-at-a-time gate.
- The conversation route answers after 8 s with what it has. Marks that land after the answer are lost.
- The attachment route keeps its own timings. It streams, so its header has to be ready before the work ends.
