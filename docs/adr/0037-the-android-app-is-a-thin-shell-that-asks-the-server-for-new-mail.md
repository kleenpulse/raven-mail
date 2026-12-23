# 0037. The Android app is a thin shell that asks the server for new mail

- **Status:** Accepted
- **Date:** 2026-12-22
- **Applies to:** `android/`, `lib/android/`, `app/api/mail/arrivals/route.ts`, `components/shell/android-shell.tsx`, `hooks/use-android.ts`, `lib/page-stop.ts`, `lib/notify/text.ts`, `hooks/use-system-notice.ts`, `hooks/use-new-mail.ts`, `hooks/use-undo-send.ts`, `hooks/use-deferred-mail-action.ts`, `hooks/use-local-weather.ts`, `lib/notify/read.ts`, `lib/store/compose.ts`, `components/mail/compose.tsx`, `components/mail/email-frame.tsx`, `components/mail/mail-reader.tsx`, `components/settings/system-notifications-row.tsx`, `.github/workflows/android.yml`

## Context

Raven works in a phone browser, but a browser tab on Android cannot do three things a mail app needs. It cannot show a notification when it is closed (see [0030](0030-system-notices-on-the-web-come-from-the-open-tab.md)). It cannot be the app that opens `mailto:` links. And it has no place on the home screen that behaves like an app, with its own Back and its own downloads.

Two facts about Raven shape every choice here.

- Mail runs on the server. The page never talks IMAP or SMTP. A mail password lives in a cookie that only the server can open.
- No Raven server reads a user's mail while the user is away. There is no push server, and adding one would mean keeping mail passwords on a server all the time.

## Decision

**A Capacitor shell that loads the Raven server. No second copy of the web app.**

- The app is a WebView made with Capacitor 9. It loads the same pages as the browser, from a Raven server, over HTTPS. Nothing from the web app is copied into the APK, so a web release reaches the phone at once and there is one code base.
- A rewrite in Kotlin or React Native was turned down. It would be a second mail client to keep in step with the first, for one person.
- A Trusted Web Activity was turned down. It cannot run a background check with the page's cookies, and it cannot take a server address from the user.
- The shell lives in `android/` with its own `package.json` and lockfile, like `desktop/`. The root install and the web build never see it.
- The package name is `io.github.kleenpulse.raven`, the same ID the desktop app uses.

**One server, chosen by the user.**

- The default server is the public one. The first-run screen has "Use my own server". The app contacts no server until the user has chosen on that screen.
- A typed address must answer like a Raven server before the app takes it. The shell asks it for new mail without a sign-in, and expects the "Not signed in" answer. Without this check, a typing mistake would lock the user into some other website.
- "Change server" is on the screen shown when the server cannot be reached, in the menu of a long press on the app's icon, and in Settings. The menu works even when the server is broken. The page can only open the shell's own dialog. The user types the address there, and the call from the page takes none, so a page can never move the app to another server.
- A release build accepts an HTTPS address only, with no path, no user name and no password in it. A debug build also accepts `http://`, so a developer can load a server on the same network.
- The app is built against Android 17 but targets Android 16 (`targetSdk` 36). An app that targets 17 cannot reach a computer on the home network until the user grants a permission, and a Raven server at home is one of the reasons to have an address field. When Google Play asks for 37, the server dialog has to ask for that permission first.
- Changing the server clears the list of mailboxes to watch and the last mail seen, and removes the notices that are still shown. Those belonged to the old server. The sign-in at the old server stays on the phone until it runs out or the user signs out there. It is a cookie for that host name, so another host never gets it. Two servers on one host name with different ports do share it, but only the server that sealed it can open it. The page's settings belong to the address as well, the lock screen switch included, so they start fresh on the new server. Saved mail and drafts belong to the address too, and stay. Before the dialog opens from Settings, the page sends what waits for Undo, because the page ends when the server changes.
- `MainActivity` builds the Capacitor config in code from the saved address. A config made that way does not read `capacitor.config.json`, so that file only names the app and the folders.

**The page can call one plugin, and nothing else.**

- With a server address set, Capacitor adds its bridge to pages from that address, and takes calls from the main frame only. A mail body is shown in a frame, so a mail cannot call the bridge.
- Capacitor registers four plugins of its own (cookies, HTTP, WebView, system bars). The shell puts a filter in front of the bridge that passes calls for `RavenShell` and drops the rest. So a script on the page cannot read cookies or make requests through native code.
- `RavenShell` has eleven small calls: `info`, `askNotices`, `showNotice`, `read`, `watch`, `seen`, `openOutside`, `file`, `shared`, `theme` and `changeServer`. It sends one event, `open`, with a page path, or with a compose link and the ids of the files shared with it.
- Capacitor also hooks into service workers, so that it can hand them files from inside an app. Raven has no service worker and the shell holds no pages, so that is off.
- Capacitor writes every call to the system log unless told not to. The shell turns that off in release builds, since a call can hold a sender and a subject.
- Kotlin checks every value that comes from the page (`Wire.kt`). An account key and a message number have a fixed shape. A notice must carry a tag made from its own mailbox and newest message, and a path that the shell's own link rules accept.
- The bridge has a version number. The page reads it with `info`. Every call from the page that does not need an answer ignores a failure, so a page that is newer than the shell still works, and so does a shell that is newer than the page. The page finds the shell by the bridge, not by the user agent. Version 2 added `changeServer` and the lock screen switch. The page shows those two settings only when the shell says 2 or more, so an older app does not get a switch that does nothing.

**New mail while the app is closed: the phone asks the server.**

- A WorkManager job runs about every 15 minutes, only when the network is up. It holds no wake lock and starts no foreground service. Android may run it later to save battery, and Settings says so.
- For each mailbox with notifications on, the job calls `GET /api/mail/arrivals` with the WebView's cookies and the `x-raven-account` header. It writes any renewed cookie back to the WebView, so a session does not run out while the user only reads notices.
- The job does nothing while the app is on screen. The page checks then, and posts its notices through `showNotice`. When the app leaves the screen the page stops checking, so only one of the two runs at a time and a page that is out of sight costs no battery.
- The page tells the shell the newest mail it has seen (`seen`). The job starts from there, so mail the user already saw in the app is not announced again.
- If the server answers 401 for a mailbox, the job stops watching that mailbox. The page adds it again the next time it is open and signed in.
- Push through Firebase was turned down. It needs a server that reads the user's mail all day, and that server would have to hold the mail password.

**The server decides what a notice says.**

- `/api/mail/arrivals` first asks the mail server if anything came in (see [0038](0038-a-phone-check-asks-for-the-next-message-number-first.md)). If so, it reads the newest 10 Inbox messages, finds the ones after the given point with the same `detectArrivals` the page uses, and drops blocked senders and the kinds of mail the user turned off. It returns the finished notice: title, body, tag, the path to open, and the message numbers.
- The words come from `noticeText` in `lib/notify/text.ts`. The web notice and the desktop notice use the same words, and a test compares them. Kotlin has no copy of those rules.
- If the blocked-senders table cannot be read, the route answers 503 and the phone shows nothing. A late notice is better than one from a blocked sender.
- The route is limited to 12 calls a minute for each mailbox.

**Notices.**

- One channel, "New mail". Raven asks for the Android notification permission only when the user turns the switch on in Settings.
- The tag is the mailbox plus its newest message. The same mail seen by the page and by the job makes one notice, not two.
- A tap opens that message in the right mailbox. If the page is loaded and listening, the shell sends it the path. If not, the shell loads the path.
- When the user reads a mail in the app, the page tells the shell (`read`) and its notice is removed.
- Every notice has a second version for a locked phone that says only "New mail". Android shows that one when the phone itself is set to hide private content.
- "Hide on Lock Screen" in Settings keeps notices off a locked phone completely (`VISIBILITY_SECRET`). An app can't ask Android to hide only the words when the phone is set to show everything, and only the system may change that rule for a channel. The choice travels with `watch` and is saved on the phone, so it also holds for mail found while the app is closed. Notices that are already shown follow it at once.

**Links.**

- A link to the Raven server stays in the app. `mailto:` opens compose. Other `http`, `https`, `tel`, `sms` and `geo` links open in another app. Everything else is blocked. `Links.kt` is a port of the rules in `desktop/links.ts`.
- A mail body sits in a sandboxed frame. In a browser, a tap on a link there opens a new tab. A WebView has no tabs, and it does not let such a frame move the page, so the tap would do nothing. The page catches the tap and sends the address through `openOutside`. The shell opens it in another app, even when it points to the Raven server, so a link in a mail can never move the app to another page.
- The app takes `raven://open/...` links from other apps. Each becomes a page path made from a fixed list of pages and keys.
- It takes `mailto:` links and shared text too, with the recipients, subject and text another app adds to them. Those go to the page as an event and open compose there. They never become part of a web address, so they do not reach a server's logs, have no length limit, and wait for the user to sign in if needed.

**Files.**

- Every preview and download in Raven ends in a `blob:` address, which exists only inside the page. Android's download manager cannot read one, and a WebView has no tabs to open one in.
- So the page listens for clicks on those links, reads the file, and sends it to the shell in parts of 768 KB through `file`. A download is written to Downloads. "Open in new tab" becomes "Open in another app": the shell writes a copy to the app's cache and hands it to the app that opens that kind of file. That is how a PDF opens. Copies older than a day are deleted when the app starts.
- A download with a real address on the Raven server goes through Android's download manager, with the WebView's cookie. The shell refuses any other server.
- On Android 8 and 9, writing to Downloads needs a storage permission. The shell does not ask for it. It saves in the app's own folder there, and the notice says where.

**Files another app shares into Raven.**

- The shell keeps only the address of each file, in memory, under a random id. The `open` event carries the ids. The page opens compose, then asks for each file with `shared`, 768 KB at a time. So the page can only read a file the user shared, and never a path it makes up.
- Compose treats them like files the user picked, with the same limits and the same offer to shrink a photo that is too big. Send waits until they have arrived. If a message with unsaved changes is open, the user is asked first, and no file is read before the answer.
- The shell takes up to 20 files, 64 MB each. That is more than a Raven server accepts in one message, so that a large photo can still arrive and be made smaller.
- It takes `content://` addresses only, and refuses the ones from its own `FileProvider`. Without that, another app could make Raven attach a file that Raven itself holds. The user always sees the files in compose before anything is sent.

**Mail that was waiting for Undo.**

- Send, archive and delete wait a few seconds so the user can undo them. A phone may stop a page soon after it leaves the screen, and newer versions of Android also cut its network. A mail could then stay behind while the user thinks it went out.
- So on a touch device, and always in this app, leaving Raven sends what is waiting at once (`lib/page-stop.ts`). Undo is gone at that point. A computer keeps the full time, because a hidden tab there keeps running.

**The screen around the page.**

- The app draws edge to edge. The page gets the real safe-area insets and pads itself with them. On a WebView older than 140, which reports them wrongly, Capacitor pads the window instead. The shell tells Capacitor from the start that Raven's pages use the whole screen, so the page does not jump when it first appears. The page sends its background colour and whether it is dark, and the shell sets the system bar icons to match.
- Back walks the page's history. With no history left, Android closes the app, and the predictive back animation stays on.
- Turning the phone, folding it or changing dark mode does not restart the activity, so the page does not reload and a draft is not lost.
- A WebView older than Chrome 111 gets a screen that asks the user to update Android System WebView. Raven's styles need 111.
- If a page has not shown up after 20 seconds, the loading screen becomes the "can't reach the server" screen. A refused certificate and a server error show it at once.
- If Android kills the WebView's process to free memory, the app loads the page again instead of closing.

**What a WebView does not have.**

- A WebView cannot print, so the page hides the Print button in the app.
- The app does not ask for the phone's location. The weather on the Overview asks for a city, as it does on the desktop.

**What stays on the phone.**

- The sign-in cookies, the server address, the mailboxes to watch (account keys, never an address) and the last mail seen for each. Backup and device transfer are off for the app, so the sealed passwords do not leave the phone that way.
- A WebView writes new cookies to disk only about every 30 seconds, and Android can stop an app soon after it leaves the screen. So the shell writes them at the moment the app leaves the screen. Without this, a new sign-in could be lost.
- A file the user saved or opened, as above. Nothing else from a mail is written to disk by the shell. A notice holds the sender and subject the server sent, and Android keeps it until it is dismissed.

**How it reaches users.**

- First the owner's own phone, then an APK on GitHub Releases. A Play Store listing is a later step.
- Apps for users are built only by `.github/workflows/android.yml`. It signs a release when the signing secrets exist. Pull requests never get them.
- Android developer verification: the owner registers a limited account for the package name and signing key before the APK goes to anyone else.

## Consequences

- With no connection the app shows its own "can't reach the server" screen. It cannot show mail offline. The page's own saved data still helps once it has loaded.
- A notice can be 15 minutes late, or later when Android saves battery. An app the user force-stopped does not check at all until it is opened again.
- Each check costs the server one sign-in to the mail server per mailbox, and reads mail only when something came in. 12 a minute is far above what one phone asks for.
- Rules do not run on mail that arrives while the app is closed. They run when the page next sees that mail, the same as a closed browser tab.
- A user who points the app at their own server trusts that server with their mail password, as they do in a browser.
- The shell and the web app are released apart. The bridge version and the ignore-a-failure rule are what keep an old shell working with a new page.
- Not done in this step: an update notice for the APK, an app lock, and Android App Links for the public site.
