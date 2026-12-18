# 0031. An Ask command shows its list first, and acts only on that list

- **Status:** Accepted
- **Date:** 2026-12-18
- **Applies to:** `lib/jev/ask/command.ts`, `lib/jev/ask/act.ts`, `lib/jev/ask/pipeline.ts`, `lib/jev/ask/retrieve.ts`, `lib/jev/ask/needs-flag.ts`, `components/jev/ask-action.tsx`, `components/jev/ask-confirm.ts`

## Context

Ask could find mail but not change it. Now a typed command like "archive every promotion older than two weeks" can archive, trash, star or mark mail as read.

One sentence can now touch 200 messages. That is the costliest mistake Ask can make, so each choice below is there to keep a wrong reading from changing mail.

## Decision

**Raven reads the verb. The engine never does.**

- `parseCommand` matches the verb at the start of the text: archive, trash (also delete, bin, get rid of, throw away), star (also flag), and "mark ... as read".
- The word after the verb must open a list of mail: all, every, the, my, newsletters, receipts and so on. So "star wars tickets", "trash talk from Sam" and "archive of last year's invoices" stay questions.
- Text that ends in a question mark stays a question, unless it starts with "can you", "please" or the like.
- Some things are not mail. "delete my account", "delete this rule", "flag this as spam" and "delete this message" stay questions. So does "mark ... as not read", which asks for the opposite.
- The engine (Jev, SubQ or Kage) plans from the words after the verb, as it does for any question: the kind of mail, the time range, the contact, unread or not. It never sees the verb, and nothing it returns can set the action. This is the same rule as in `lib/rules/engine.ts`.
- A command skips the rank step. The engine does not reorder the list, mark rows as weak, or decide which rows fall under the cap.

**A command that leaves mail out is refused.**

- Ask finds mail by what you name. It has no way to find "everything except receipts", and the planner would read that as "receipts", the opposite of what you typed.
- So a command with "except", "but", "not", "without", "other than", "no" and the like (`EXCLUDES` in `command.ts`) gets no list and no button. The answer says Ask can't do that yet and tells you to name the mail, then leave rows out with the X.
- The check runs before the mailbox is read and before the engine is asked. A refused command can never carry targets.
- The word list is wide on purpose. A topic with "not" in its name is refused too. A refusal costs one more sentence. A wrong list could cost 200 messages.

**The list on screen is the list that changes.**

- The answer carries the targets as folder and uid. Confirm acts on those uids. It never searches again, so new mail that arrives in between is not touched.
- Only Inbox rows are targets. Ask also reads Sent, and a command must not archive your own sent mail.
- Mark as read takes only unread rows. Star takes only rows with no star. So Undo can take the flag off the same rows and nothing else.
- At confirm, a row that a cached list already shows with the flag is skipped (`needsFlag`). This covers a star you added between the preview and the click.
- At most 200 rows (`ACT_LIMIT`). The mail actions accept 500 uids in one call. When more match, the words say "the first 200 of 431".
- The turn remembers which mailbox asked. In another mailbox the panel offers no button. After 15 minutes it asks you to ask again, because the uids may be old.

**Time ranges.**

- A command with no time range reads the whole 30-day window, not the default range of its kind of mail. Without this, "mark all unread as read" would only reach today's mail. A plain question keeps its default.
- "older than two weeks" is a length of time from now, 14 times 24 hours. It is not calendar days, so the time zone can't move it. Mail exactly that old stays out. A month is 30 days.
- Kinds of answers with no date frame (volume, reply speed, top contacts, help, and newsletters for a plain question) drop the age. The "Searched" line never claims a cut that was not made.
- For a command, topic hits from the whole-mailbox search pass the same filters as the 30-day rows. For a question they skip the time range, as before. That is fine for a list to read and wrong for a list to trash.

**Undo.**

- Archive and trash go through the deferred queue (see [0012](0012-undo-windows-for-send-and-mail-actions.md)), with the asking mailbox as owner.
- Star and mark as read are sent at once, with an Undo toast for 8 seconds.

**The keyboard.**

- The preview never takes focus from a text box. If your cursor is in the Ask box, it stays there, so you can type a follow-up like "no, only from Stripe". An earlier build moved focus to the confirm button, and the space in that follow-up would have pressed it.
- Enter in the empty Ask box confirms the newest list (`confirmOnEnter`). With any text in the box, Enter asks that text as usual. Older lists need a click.
- The confirm button takes focus only when nothing else has it.
- For the first 400 ms the list ignores clicks and Enter. Each early Enter starts the 400 ms again, so a held key or a row of fast presses can't confirm a list you have not seen.
- After you confirm with Enter, focus stays in the box you were in.

**"Make this a rule" opens the rule editor. It does not save a rule.**

- A rule is judged by the engine on each new message. It can match different mail than the list Ask showed. So the link only fills in the words and the action, and the editor makes you preview the rule before you save it.
- The link is left out when the command has a time range or an age, is about unread mail only, or is about files. A rule can't express those.

## Consequences

- "Archive everything except receipts" does not work yet. To build it, the plan needs a real "leave out" field that the retrieval applies, and the refusal can go for the cases that field covers.
- A command reaches the last 30 days of mail, plus whole-Inbox hits for a topic. "older than a month" will mostly find nothing, and the answer says how far back Raven read.
- A new verb goes in `VERBS`, and the words that may follow it in `OBJECT`. Loose verbs like "remove" or "clear" were left out because they start too many plain questions.
- "Needs my reply" and "who owes me" answers can't be acted on yet. Their rows carry no read or star state.
- Moving mail to a folder is not a command yet. It needs a folder name matched to a real folder.
- Turns are kept in sessionStorage. If the shape of `AskAnswer.action` changes, old turns still have the old shape until the tab closes.
