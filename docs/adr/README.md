# Architecture decision records

Raven's code has no comments (see [0001](0001-no-code-comments.md)). When a piece of code does something for a reason you can't see from the code itself, the reason lives here.

## How to find the reason for a file

Search this folder for the file's path. Every ADR starts with an **Applies to** line:

```sh
git grep -n "lib/mail/imap.ts" -- docs/adr
```

## How to write one

1. Copy [0000-template.md](0000-template.md) to the next free number: `NNNN-kebab-slug.md`.
2. One ADR holds one decision. Name the decision in the title, not the file.
3. Keep the numbers, the provider quirks and the "what breaks if you undo this" part. Leave out anything the code already says.
4. Add a row to the index below.
5. When a decision changes, don't rewrite history. Mark the old ADR `Superseded by NNNN` and write a new one.

## Index

| ADR | Decision | Applies to |
|---|---|---|
| [0001](0001-no-code-comments.md) | No code comments: decisions go in ADRs, hacks go in issues | all linted JS/TS, `lint/no-comments.mjs`, `eslint-suppressions.json` |
| [0002](0002-mail-renders-in-sandboxed-srcdoc-frame.md) | Mail HTML renders in a sandboxed srcdoc frame | `lib/mail/sanitize.ts`, `lib/mail/headers.ts`, `components/mail/email-frame.tsx` |
| [0003](0003-attachment-safety-and-download-headers.md) | Active attachment types never render; filenames are encoded strictly | `lib/mail/attachment.ts` |
| [0004](0004-attachment-bytes-cached-in-memory.md) | Attachment bytes are cached in memory, server and browser | `lib/mail/attachment-cache.ts`, `lib/mail/preview-cache.ts`, `lib/mail/imap.ts` |
| [0005](0005-imap-connection-budget.md) | IMAP work runs inside a per-mailbox connection budget | `lib/mail/imap.ts`, IMAP tests |
| [0006](0006-tls-required-before-login.md) | IMAP and SMTP must have TLS before the password is sent | `lib/mail/imap.ts`, `lib/mail/smtp.ts` |
| [0007](0007-uids-uidvalidity-and-paging.md) | Lists page by UID; UID keys are scoped by UIDVALIDITY | `lib/mail/imap.ts`, `lib/mail/cache-pages.ts`, `lib/mail/arrivals.ts`, `lib/mail/preview.ts` |
| [0008](0008-bodies-previews-and-preload-budgets.md) | Bodies: peek, partial previews, budgeted preload | `lib/mail/preview.ts`, `lib/mail/preload.ts`, `lib/mail/mime.ts`, `lib/mail/snapshot.ts` |
| [0009](0009-mime-section-mapping.md) | Attachment sections come from BODYSTRUCTURE, not mailparser | `lib/mail/mime.ts` |
| [0010](0010-imap-search-folders-and-snapshot.md) | Search, the folder index, and the shared snapshot | `lib/mail/imap.ts`, `lib/mail/snapshot.ts` |
| [0011](0011-conversation-threading.md) | Conversation threading and whole-thread actions | `lib/mail/thread.ts`, `lib/mail/imap.ts`, `lib/mail/deferred-actions.ts` |
| [0012](0012-undo-windows-for-send-and-mail-actions.md) | Sends and mail actions wait out an undo window | `lib/mail/pending-send.ts`, `lib/mail/deferred-actions.ts`, `hooks/use-undo-send.ts` |
| [0013](0013-compose-inline-images.md) | Compose holds inline images as cid attachments | `lib/mail/inline-images.ts`, `lib/mail/smtp.ts` |
| [0014](0014-compose-text-quote-and-signature.md) | Compose text, the quote, and the signature | `lib/mail/rich-text.ts`, `lib/mail/reply.ts`, `lib/mail/signature.ts` |
| [0015](0015-smtp-sending-and-size-limits.md) | Sending: headers, the Sent copy, size limits per host | `lib/mail/smtp.ts`, `lib/mail/send-limits.ts`, `next.config.ts` |
| [0016](0016-reply-all-recipients.md) | Who reply and reply-all go to | `lib/mail/reply.ts` |
| [0017](0017-list-unsubscribe.md) | Unsubscribe: what the button may do, and how safely | `lib/mail/headers.ts`, `lib/mail/unsubscribe.ts` |
| [0018](0018-dev-mailbox-simulates-a-real-server.md) | The dev mailbox behaves like a real server, with pinned numbers | `lib/mail/dev-store.ts`, `lib/mail/dev-seed.ts`, `lib/mail/dev-fixtures.ts` |
| [0019](0019-pure-mail-modules.md) | Mail logic lives in pure modules | `lib/mail/*` pure modules |
| [0020](0020-small-mail-decisions.md) | Small mail decisions (contacts, layout cookie, offline check, not junk, split inbox) | `lib/mail/contacts.ts`, `lib/mail/reader-layout.ts`, `lib/mail/reach.ts`, `lib/mail/split-inbox.ts` |
| [0021](0021-bun-test-pending-promise-after-abort.md) | Tests don't use `.rejects` on a promise pending after an abort | `lib/mail/imap-connect.test.ts` |
| [0022](0022-session-cookie-renews-while-used.md) | The session cookie renews while you use Raven | `lib/session.ts`, `lib/server/guard.ts` |
| [0023](0023-windows-shutdown-holds-for-a-clean-quit.md) | On Windows shutdown, Raven holds the session until it has quit | `desktop/main.ts`, `desktop/lifecycle.ts` |
| [0024](0024-subq-second-engine-and-savant-writing.md) | SubQ is a second decision engine, and Savant writes only with the user's own key | `lib/jev/client.ts`, `lib/subq/`, `app/api/subq/` |
| [0025](0025-mail-routes-report-where-the-time-went.md) | Mail read routes report where the time went | `lib/server/request-timing.ts`, `lib/mail/imap.ts`, `app/api/mail/` |
| [0026](0026-flag-changes-keep-the-cached-lists.md) | A flag change keeps the cached lists and does not load them again | `hooks/use-mail.ts` |
| [0027](0027-one-cookie-per-mailbox-and-requests-name-theirs.md) | Each mailbox has its own cookie, and every request names its mailbox | `lib/session.ts`, `lib/server/guard.ts`, `lib/account-request.ts`, `lib/actions/` |
| [0028](0028-the-tab-picks-its-mailbox-and-state-is-bound-to-it.md) | The tab picks its mailbox, and mailbox state is bound to it | `components/providers/account-provider.tsx`, `lib/account-pick.ts`, `lib/account-bind.ts`, `lib/store/compose.ts` |
| [0029](0029-mailboxes-not-on-screen-are-watched-from-the-page.md) | Mailboxes that are not on screen are watched from the page | `components/mail/other-mailboxes.tsx`, `lib/mail/other-mail.ts`, `components/mail/new-mail-banner.tsx`, `desktop/bridge.ts` |
| [0030](0030-system-notices-on-the-web-come-from-the-open-tab.md) | System notifications on the web come from the open tab | `lib/notify/web.ts`, `hooks/use-system-notice.ts`, `hooks/use-new-mail.ts`, `components/settings/system-notifications-row.tsx` |
| [0031](0031-ask-commands-show-the-list-before-they-act.md) | An Ask command shows its list first, and acts only on that list | `lib/jev/ask/command.ts`, `lib/jev/ask/act.ts`, `lib/jev/ask/pipeline.ts`, `lib/jev/ask/retrieve.ts`, `components/jev/ask-action.tsx` |
| [0032](0032-a-triage-run-stages-every-move-and-applies-them-once.md) | A triage run stages every move and applies them once | `lib/triage/run.ts`, `components/triage/triage-run.tsx`, `components/triage/run-store.ts` |
| [0033](0033-a-person-page-reuses-the-overview-maths-and-says-what-each-number-rests-on.md) | A person page reuses the Overview's maths and says what each number rests on | `lib/insights/person.ts`, `lib/insights/metrics.ts`, `lib/people/link.ts`, `app/api/people/route.ts`, `components/people/` |
| [0034](0034-the-raven-bar-is-a-second-window-that-only-asks-the-main-window-to-act.md) | The Raven bar is a second window that only asks the main window to act | `desktop/bar.ts`, `desktop/bar-window.ts`, `desktop/bar-preload.ts`, `desktop/bridge.ts`, `app/bar/page.tsx`, `components/bar/raven-bar.tsx`, `lib/bar/items.ts`, `components/shell/desktop-ask.tsx` |
| [0035](0035-a-life-card-repeats-what-one-mail-says.md) | A life card repeats what one mail says, and nothing else | `lib/life/`, `app/api/life/route.ts`, `components/overview/life-cards.tsx`, `hooks/use-life-cards.ts` |
| [0036](0036-a-scheduled-mail-waits-on-this-computer-and-is-never-sent-twice-on-its-own.md) | A scheduled mail waits on this computer, and is never sent twice on its own | `lib/scheduled/`, `lib/mail/deliver.ts`, `lib/actions/scheduled.ts`, `app/api/scheduled/route.ts`, `hooks/use-scheduled.ts`, `components/mail/send-later.tsx`, `components/mail/scheduled-dialog.tsx` |
| [0037](0037-the-android-app-is-a-thin-shell-that-asks-the-server-for-new-mail.md) | The Android app is a thin shell that asks the server for new mail | `android/`, `lib/android/`, `app/api/mail/arrivals/route.ts`, `components/shell/android-shell.tsx`, `lib/notify/text.ts`, `.github/workflows/android.yml` |
| [0038](0038-a-phone-check-asks-for-the-next-message-number-first.md) | A phone's mail check asks for the next message number first | `lib/mail/imap.ts`, `app/api/mail/arrivals/route.ts` |
| [0039](0039-deleting-saved-data-also-signs-the-mailbox-out.md) | Deleting the saved data of a mailbox also signs it out | `lib/saved-data/`, `app/api/account/data/route.ts`, `hooks/use-saved-data.ts`, `components/settings/delete-data-row.tsx` |
| [0040](0040-a-refused-mail-command-is-an-error.md) | A refused mail command is an error | `lib/mail/refused.ts`, `lib/mail/imap.ts`, `lib/actions/mail.ts`, `lib/rules/activity.ts`, `lib/rules/run.ts`, `hooks/use-deferred-mail-action.ts`, `hooks/use-read-on-open.ts` |
| [0041](0041-a-send-is-asked-once-and-a-lost-answer-is-its-own-result.md) | A send is asked once, and a lost answer is its own result | `app/api/mail/send/route.ts`, `lib/mail/post-send.ts`, `lib/mail/send-once.ts`, `lib/mail/smtp.ts`, `lib/mail/pending-send.ts`, `hooks/use-undo-send.ts`, `lib/store/compose.ts` |
| [0042](0042-a-teammates-reply-to-an-outsider-takes-the-thread-off-your-list.md) | A teammate's reply to an outsider takes the thread off your list | `lib/insights/teammate.ts`, `lib/insights/metrics.ts`, `lib/mail/preview-pick.ts`, `lib/mail/snapshot.ts`, `lib/blocks/match.ts` |
