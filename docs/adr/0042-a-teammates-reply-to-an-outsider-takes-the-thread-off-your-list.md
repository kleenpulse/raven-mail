# 0042. A teammate's reply to an outsider takes the thread off your list

- **Status:** Accepted
- **Date:** 2026-12-26
- **Applies to:** `lib/insights/teammate.ts`, `lib/insights/metrics.ts`, `lib/mail/preview-pick.ts`, `lib/mail/snapshot.ts`, `lib/blocks/match.ts`

## Context

"Needs reply" looked only at the newest message of a thread. If a person wrote it and you were in To, you owed a reply. So when a client wrote to you and a teammate, and the teammate answered with you in To, the thread stayed on your list and said that the teammate was waiting on you. With you in Cc it left the list, but only because Cc mail never counts.

## Decision

The thread leaves the list when its newest message is a teammate's reply to an outsider. All of these must be true:

- **The sender is a teammate:** the same mail domain as you, but not your own address. Shared providers (gmail.com, yahoo.co.uk) are not a team. The list of them is the one that "block the whole domain" uses.
- **The reply is addressed to an outsider who wrote in this thread.** A teammate who writes only to you ("this one is yours") has not answered for you.
- **The reply asks nothing.** Only its own words count. The subject and the quoted mail still hold the question that it answers, so `Re: Can you send it?` must not count. That is why this doesn't use `expectsReply`, which reads the subject. A "?" inside a link doesn't count either.
- **Its text is known.** Without a preview the thread stays: a reminder too many beats a missed one.

The snapshot reads previews for the 15 newest human mails in the Inbox. A teammate's reply gets one too, however old it is in the window, up to 30 of them. Without that, a thread that had left the list would come back as soon as 15 newer mails arrived.

## Consequences

- Raven reads only your mailbox. A reply that leaves you out can't be seen, and the thread stays. Closing that needs state shared by a team.
- A question in the reply that is meant for the outsider also keeps the thread on the list. We take that, on the safe side.
- Teams that use several domains, or a subdomain each, are not seen as one team.
- The quote is found by the English headers of common mail apps. In another language, a quoted question can keep the thread on the list.
- When the outsider writes again, the thread comes back, also for a plain "thanks".
