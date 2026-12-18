# 0035. A life card repeats what one mail says, and nothing else

- **Status:** Accepted
- **Date:** 2026-12-18
- **Applies to:** `lib/life/`, `app/api/life/route.ts`, `components/overview/life-cards.tsx`, `hooks/use-life-cards.ts`

## Context

The Overview now shows a card for each package, flight and bill found in the Inbox. A package card shows its status and tracking number. A flight card shows the flight, the airports and the departure time. A bill card shows the amount and the due day.

The facts come from the mail, and anyone can send a mail. Package and invoice mail is also the most common phishing bait. So a card must not make a mail look more trusted than it is, must not be able to break the Overview, and must not tell anyone outside what the user ordered or where they fly.

## Decision

**A card says what the mail says. Raven checks nothing and adds nothing.**

- No request leaves the app for a card. No carrier lookup, no flight status, no logo or image.
- No link from the mail is ever shown. A card has one link, "Open mail", which opens the message inside Raven. Tracking and confirmation codes can be copied. Markup fields that hold addresses (`url`, `trackingUrl`, `potentialAction`) are never read.
- Every card shows the real `From` address of the mail. A carrier or item name from the markup is shown as a detail and never takes the sender's place. A test covers a sender whose markup names another brand.
- A carrier or item name is the only free text a card takes from the markup, so `plainName` in `lib/life/markup.ts` drops a name that could carry an address or a phone number: one with `://`, `www.`, `@`, a slash, `<` or `>`, a dot between a word and two or more letters (`evil.example`, `bit.ly`), or seven or more digits. A carrier name may hold only letters, digits, spaces and `& ' . -`. The name is dropped and the card stays, as "Package" or "Order N".
- A bill read from text says so in its label: "Mail says a bill is due".
- The strip says so in its header: "What your mail says. Raven does not check it with the carrier, airline or biller."
- Each card says where its facts come from: "Mail data" or "Mail text".
- No engine is involved. Jev, Kage and SubQ do not pick the mail or fill the fields.

**Two sources, both strict.**

- *Mail data* is schema.org JSON-LD inside the mail: `ParcelDelivery`, `Order`, `FlightReservation`, `Invoice`. `lib/life/markup.ts` reads it.
- *Mail text* is the words of the mail, and only where the mail labels them. `lib/life/text.ts` reads it.
  - A package needs a subject that says shipped, on the way, out for delivery or delivered, plus a labelled tracking or order number in the body. A subject about a failed or held delivery gives no card.
  - A bill needs a billing subject and a labelled due day with the year in it. `05/01/2027` is not read, because it can mean two days. A subject that says paid or receipt gives no card.
  - Flights are never read from text.
- For one kind of thing in one mail, the data wins over the text. When two blocks in one mail disagree about the same thing, that thing gets no card, and the text does not fill the gap.
- Nothing is guessed. No delivery day worked out from a weekday name, no year added to a date, no currency picked for a `$`. An amount is kept as text with the symbol or code as written. No number maths is done on it.
- A time is shown as the mail writes it, with its UTC offset ("Time as the mail gives it, UTC-08:00") or with "zone not stated". It is never moved into the reader's zone.

**The markup is input from a stranger.**

- At most 128 KB of one body part is fetched for a mail, and at most 300,000 characters of it are read.
- The reader looks at up to 64 script tags, reads up to 8 JSON-LD blocks of up to 64,000 characters each, walks at most 8 levels deep and 400 objects, and keeps at most 4 facts per mail.
- Script tags are found with a forward scan, not with a pattern that can run back over the mail. The HTML-to-text step is its own forward scan too (`plainFromHtml`). `htmlToText` in `lib/mail/mime.ts` is made for 1.5 KB previews and is not used here.
- Fields are read with `Object.hasOwn`. The type picks a reader through a fixed `switch`. Names are cut to one line, with control and text-direction characters removed. Codes, airports, dates and amounts must match a fixed shape or they are left out.
- `factsFrom` catches every error. A mail that cannot be read gives no card and the Overview still loads. Tests cover broken JSON, wrong types, a `javascript:` link, a 5 MB mail, blocks nested 20,000 deep, and thousands of tags that never close.

**What is read, when, and where it is kept.**

- The 30-day snapshot holds headers only (see [0010](0010-imap-search-folders-and-snapshot.md)). `lifeCandidates` picks Inbox mail from other people whose subject has a word like order, delivery, flight, booking, invoice or bill, newest first, up to 24.
- `readLifeFacts` then fetches the structure of those messages and one body part each: the HTML part, or the plain part when there is no HTML. The fetch is `BODY.PEEK` on a read-only mailbox, so it never marks mail as read. Before reading, it checks that the message still has the Message-ID the snapshot saw.
- Only the small facts taken from a mail are kept, in server memory, for up to 2,000 messages. Bodies are not kept. A mail that was read once is not fetched again, so a second load opens no connection. Nothing is written to disk, to a database or to IndexedDB. The `life` query is not in the list that `lib/query-persist.ts` saves.
- Cards belong to the mailbox they were read from. The cache key starts with the session key.

**Cards go away on their own.**

- A package stays 14 days after its newest mail, or until its expected day has passed if that is later. A delivered package stays 2 days.
- A flight goes at its departure time when the mail gives a UTC offset. With no offset it stays through its day.
- A bill stays until 3 days after its due day, and says "was due" once it is late.
- A later mail about the same package updates the card. Packages are tied by tracking or order number, and only between mail from the same sender host. A newer mail about the same booking replaces the flight.
- The server filters with its clock and the page filters again with its own, using the same function, so a cached answer cannot keep a flight that has left.

**Where it sits.**

- The cards are a strip above the board, like follow-ups, and not a board widget. A widget holds its place on the grid when it has nothing to show. The strip draws nothing when no card is found.
- It shows 3 cards and a "Show more" button for the rest, up to 12. Under 640 px wide it shows 1.
- Each card can be hidden. That is kept on the device, per mailbox. Settings has a switch for the whole strip, and turning it on again brings hidden cards back. With the switch off, the page does not call the API.

## Consequences

- Mail without JSON-LD and without clear labels gets no card. This is on purpose: a missing card is better than a wrong one.
- A name can still be a short instruction in plain words ("Pay customs fee today"), or an address written to dodge the check ("evil dot example"). The real sender address on the card and the header line are what the reader has against that.
- Some honest names are dropped too, like "Node.js handbook". The card then shows the order number.
- A card can still repeat a lie. A phishing mail with valid markup or a "has shipped" subject and a tracking label gets a card. The real sender address on the card, the missing links and the header line are the answer to that. Raven does not read `Authentication-Results`, so it cannot say that a sender is who it claims to be.
- Two addresses of one shop on different hosts (`orders@shop.example`, `ship@mail.shop.example`) give two cards for one package.
- "Today" is the reader's day. A flight with no UTC offset can stay up to a day too long or leave a few hours early for a reader far from the airport.
- A message moved out of the Inbox keeps its card until the next snapshot, up to a few minutes.
- The first load after a server start reads up to 24 mail bodies, about 3 MB at the very most. Later loads read only new mail.
