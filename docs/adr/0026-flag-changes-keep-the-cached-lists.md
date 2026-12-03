# 0026. A flag change keeps the cached lists and does not load them again

- **Status:** Accepted
- **Date:** 2026-12-03
- **Applies to:** `hooks/use-mail.ts`, `hooks/use-set-flags.dom.test.tsx`

## Context

Opening an unread message marks it read. A star is the same kind of change. Raven writes the change into its cached lists before it asks the server, so the row changes at once.

After the server answered, Raven still loaded every list page of the folder again, and the folders. Each of those is its own sign-in to the mail server (see [0005](0005-imap-connection-budget.md)), and they queue for the same 4 connections as the message you just opened. With the split inbox a folder can have 7 pages loaded, which is 350 messages.

Those loads brought back what the cache already had.

## Decision

After the server accepts a flag change, the lists are **not** loaded again when all of these are true:

- The change did not take a star off. Gmail has a Starred folder that only holds starred mail, and Raven can't tell which folder that is. A message that loses its star there has to leave the list, so taking a star off always loads the list again.
- No list load for that folder was running when the change started. The change cancels such loads to protect its own edit, so a cancelled load has to be started again.
- No list load for that folder is running when the server answers. A load that started before the answer may carry the old flags.
- The cached rows still show the flags that were set. If a refresh landed in between and put the old flags back, this is false.

If any of them is false, or the server refused, Raven loads the lists and the folders again, as it did before. A refused change is put back first.

The folders are still loaded again, but once, 3 s after the last flag change (`FOLDERS_SETTLE_MS`):

- Gmail shows one message in several folders (its labels and All Mail), so other folders' unread counts change too. The cache can't work those out.
- A message opened from the Overview or Ask may not be in any loaded list. Then the local unread count has nothing to count from.
- 3 s keeps this load out of the way of the message, its conversation and its two neighbours, which all load when you open a message. Stepping through ten unread messages loads the folders once, not ten times.
- If another flag change is still waiting for the server when the 3 s are up, the load is skipped. It would bring back a count from before that change. That change loads the folders itself when it ends.

The Overview is marked out of date, as before. It loads again only where it is on screen.

**Mark read** and **Mark unread** on a selection are not part of this. They can reach messages of a conversation that the list never loaded, so they still load the list again.

## Consequences

- For a message opened from outside the list, the folder's unread count now changes about 3 s later than before.
- No folder holds only unread mail today. If one is ever added, like an unread-only view, a row will stay in it after you read it, until the next load. Decide then whether that view should load again, as taking a star off does.
- The server still drops its 30-day snapshot on every flag change (`lib/actions/mail.ts`). That is a separate cost and is not changed here.
- The test file shows each rule failing on purpose. If you change the rules, change the tests with them.
