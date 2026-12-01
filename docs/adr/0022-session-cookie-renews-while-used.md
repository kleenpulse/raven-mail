# 0022. The session cookie renews while you use Raven

- **Status:** Accepted
- **Date:** 2026-12-01
- **Applies to:** `lib/session.ts`, `lib/server/guard.ts`

## Context

The session cookie was written once, at sign-in, with a 14-day `maxAge`. Nothing wrote it again, so it ran out 14 days after sign-in however much you used Raven. On the desktop app that meant waking up signed out with no warning. The owner hit it twice, on 15 Nov and 1 Dec 2026, each time right after a 14-day mark.

## Decision

- `setSession` stamps `issuedAt` inside the sealed cookie every time it writes it.
- `requireApiSession`, which every API route calls, writes the cookie again with a fresh 14-day `maxAge` once `issuedAt` is a day old (`RENEW_AFTER_MS`). A cookie with no stamp, from before this change, is renewed the first time it's used.
- It renews at most once a day, so most responses send no `Set-Cookie`.
- It lives in the route handlers, not in a `proxy.ts`. A proxy makes Next buffer every request body, with a 10 MB cap (`proxyClientMaxBodySize`). That would break the 26 MB sends on Docker and desktop (see [0015](0015-smtp-sending-and-size-limits.md)).

## Consequences

- 14 days is now an idle limit. You're signed out only if you don't open Raven for 14 days. Sign out still clears the cookie right away.
- A copied cookie stays valid as long as someone keeps using it. Before, it died 14 days after sign-in. The cookie already holds the mailbox password, so the risk is the same kind, just longer.
- Server components can't write cookies, and server actions don't renew. Loading a page doesn't renew by itself. The API calls the app makes while you use it do, starting with the mail list.
- If you move the renewal into a proxy, raise `proxyClientMaxBodySize` to the send limit first, or sends over 10 MB break.
