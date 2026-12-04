# 0030. System notifications on the web come from the open tab

- **Status:** Accepted
- **Date:** 2026-12-04
- **Applies to:** `lib/notify/web.ts`, `hooks/use-system-notice.ts`, `hooks/use-new-mail.ts`, `components/settings/system-notifications-row.tsx`, `components/mail/new-mail-banner.tsx`, `components/mail/other-mailboxes.tsx`

## Context

[0029](0029-mailboxes-not-on-screen-are-watched-from-the-page.md) made the page watch every signed-in mailbox. The desktop app turns that news into a system notification. On the web there was only the pop-up inside the page, and a hidden tab did not check for mail at all. So a person who works in another tab or another app saw new mail only after they came back to Raven.

Raven has no service worker and no push server. The mail is read with the user's own session, on request, and nothing runs for them while no page is open.

## Decision

- **The open tab shows the notification itself,** with the browser's `Notification`. There is no service worker and no push. Raven has to stay open in a tab.
- **It is the same setting as in the desktop app,** `notify.system`, and the same row in Settings. On the web the setting works only after the browser said yes, so the switch shows on only when both are true.
- **Raven asks the browser only when the user turns the switch on.** It never asks by itself. Browsers want the question to come from a click, and a question at page load is the kind people block.
- **After a yes, Raven shows one notification at once: "Notifications are on".** It proves to the user that notifications reach them. It also finds browsers that say yes but cannot show a notification from a page (Chrome on Android). There the call throws, and the row then says the browser can't do it.
- **A blocked or missing browser feature locks the switch and says why.** Raven cannot ask again after a no. Only the browser's own site settings can change it.
- **While the setting works, a hidden tab keeps checking for mail.** `useNewMail` reads this from `useChecksInBackground`. With the setting off, or without the browser's yes, a hidden tab stops checking, as before. The desktop app always checks.
- **One function decides where a notice goes,** `useSystemNotice`. With the desktop bridge it hands the items to the desktop app. Without it, it shows a web notification. The open mailbox and the watchers both call it, so the rules are the same: only when the setting is on, only when this window does not have the focus, and with the mailbox's address on the last line when more than one is signed in.
- **The words are the same as the desktop app's.** `desktop/` cannot be imported by the web app, so `noticeText` repeats `newMailNotice`. A test compares the two.
- **A click brings the tab forward, switches to the mailbox, and opens the message.** It uses `requestSwitch(account, path)`, the same way a desktop notice does.
- **Before it shows a notice, a tab asks the other Raven tabs if one of them is in use.** It asks on a `BroadcastChannel` and waits 150 ms. A tab that has the focus answers, and then no notice is shown, because that tab already shows the pop-up. Each tab picks its own mailbox ([0028](0028-the-tab-picks-its-mailbox-and-state-is-bound-to-it.md)), so two Raven tabs are a normal way to work.
- **The tag is the mailbox and its newest message.** Two hidden tabs that see the same mail make the same tag, and the browser shows one notification, not two.

## Consequences

- With the setting on, a hidden tab makes the same requests as a visible one: one small Inbox request per mailbox per check. Rules also run on new mail while the tab is hidden.
- Browsers slow the timers of a hidden tab. Chrome lets a tab that was hidden for 5 minutes wake once a minute, so the 20 s setting becomes about 60 s there. A tab the browser put to sleep or threw away to save memory does not check at all.
- Closing the last Raven tab ends the notifications. Mail that arrives with no tab open is not announced. That would need push from a server that reads the user's mail while they are away, and Raven does not do that.
- Phone browsers are left out. Safari on iOS has no `Notification` in a normal tab, and Chrome on Android cannot show one from a page.
- The first notification after a yes is the only one Raven shows that is not about mail.
- If the user turns notifications off for the browser in the system's own settings, the browser still says yes and Raven cannot know. The first "Notifications are on" notice is how the user finds out.
- The line in 0029 that said system notices on the web are a later step is now done by this record.
