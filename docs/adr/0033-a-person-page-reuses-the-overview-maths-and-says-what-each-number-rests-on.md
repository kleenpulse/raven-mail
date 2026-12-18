# 0033. A person page reuses the Overview's maths and says what each number rests on

- **Status:** Accepted
- **Date:** 2026-12-18
- **Applies to:** `lib/insights/person.ts`, `lib/insights/metrics.ts`, `lib/people/link.ts`, `app/api/people/route.ts`, `components/people/`

## Context

A person page shows everything between you and one address: how much mail went each way, how fast each of you replies, what is still open, the conversations and the mail with files. You open it from the sender's name in the reader, from the People list, or by typing an address.

Three things could make this page lie. Its numbers could differ from the Overview's. A number could look exact when it rests on almost nothing. And the address comes from the URL, so anyone can put anything there.

## Decision

**One set of maths.**

- `computeInsights` in `lib/insights/metrics.ts` is the old body of `computeOverview`. It returns the Overview plus the rows, every sender and the reply times per contact. `computeOverview` now returns its `overview` part, and nothing else changed for it.
- `computePerson` calls `computeInsights` and filters. It does not work out reply times, threads, obligations or day bins again. A test checks that a person's counts, reply time, day bars and open items equal the Overview's for the same mailbox.
- The page reads the same 30-day Inbox and Sent snapshot as the Overview (see [0010](0010-imap-search-folders-and-snapshot.md)). The snapshot is shared, so the page costs no second pass over the mailbox.

**Every number says what it rests on.**

- Each count says its window on the page: "last 30 days" for mail, "last 14 days" for open items (`OBLIGATION_DAYS`).
- A reply time is a median. It shows how many replies it comes from. With fewer than 2 replies (`MIN_REPLY_SAMPLES`) the page shows the count and no time.
- Lists are cut at 30 conversations and 12 emails with files. A cut list says "newest 30 of 42".
- When the snapshot itself was cut, the page says "Based on the latest 1,500 messages per folder."
- "Likely local time" comes from the UTC offset in the `Date` header of their newest email that has one. The card says so, says how old that email is, and says it can be wrong. No offset, no card.

**Who is not "the other person".**

- The signed-in address is `self`. So is the address of any other mailbox signed in on this device. The page shows counts and leaves out reply times, open items and local time.
- An automated sender is `machine`: a no-reply style mailbox name, or a sender whose mail the Overview does not file under people. Same short page.
- Raven has no list of aliases. An alias of yours that is not a signed-in mailbox looks like any other person.

**The address in the URL is input, not data.**

- The link is `/people?a=<address>`. `personLink` builds it with `URLSearchParams`, so the address is encoded once and can't add fields.
- `cleanAddress` is the one gate, used by the page, the API route and the reader link. It trims, lower-cases, and refuses anything that is not one bare address: spaces, `<`, `>`, quotes, commas, a second `@`, more than 320 characters. It does not ask for a dot in the host. Compose does, but mail from a local server (`root@localhost`) is real mail and its sender gets a page.
- A refused value is never shown back and never sent to the server. The page says "That is not an email address."
- The API compares addresses lower-cased. A valid address with no mail in the window gets a 200 and an empty page, so the answer does not depend on who is asked about.
- The route uses `requireApiSession` like every mail route, so it reads the mailbox the tab is bound to (see [0028](0028-the-tab-picks-its-mailbox-and-state-is-bound-to-it.md)). The query key holds the mailbox, so a switch never shows the other mailbox's numbers.
- `/people` is behind the workspace layout's login redirect and is in the `robots.ts` disallow list.

## Consequences

- The page only knows the last 30 days of Inbox and Sent. Older mail, other folders and archived mail are not counted. "Search the Inbox" on the page opens Mail's search with the address filled in. That search covers one folder at a time (the Inbox first), so mail in another folder is found by picking that folder in Mail.
- There is no list of links a person sent. The snapshot holds headers, not bodies.
- A new number on the page should come out of `computeInsights`. If the Overview does not need it, add it to `Insights`, not to a second pass over the rows.
- The People list is the Overview's top senders that are people, 24 at most. Anyone else is reached by address.
