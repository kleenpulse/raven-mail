# Changelog

All notable changes to Raven are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

Releases are cut with `bun run bump patch|minor|major` — it moves the
Unreleased section under a new version heading, syncs package.json,
commits, and tags. Keep user-visible changes in the Unreleased section
as you work — it ships inside the app.

## [Unreleased]

## [0.25.0] - 2026-12-26

### Added

- Groundwork for a Raven app for Android. The app is not out yet. When it is, a "Phone Notifications" switch in Settings will tell you about new mail while Raven is closed. It checks about every 15 minutes, never announces a sender you blocked, and a tap opens the message in the right mailbox. You will also be able to share photos, files and text from other apps into a new mail, to keep new mail off the lock screen, and to change the Raven server in Settings.
- On a phone or tablet, compose has a camera button. It takes a photo and attaches it.
- "Delete Saved Data" in Settings, under Account. It deletes everything Raven's database holds for that mailbox: rules, blocked senders, reminders, connections, the activity list, how you arranged your Overview and your place in the tour. In the desktop app it also cancels your scheduled mail. You see the list first, and then Raven signs you out of that mailbox. Your mail is not touched.
- A privacy page. It says in plain words what Raven does with your password and your mail, what is kept and for how long, and which other companies get something. You find it at the bottom of the home page, under the sign-in button, and in Settings, About.

### Changed

- Writing help (summaries, reply drafts and the written brief) now uses SubQ Savant 1.5, the newer version of the model. It costs the same as 1.4 on your SubQ key. SubQ is still opening 1.5 to everyone, so if your key can't use it yet, Raven asks 1.4 instead.
- Ask and Deep triage now ask for SubQ Snap 1.3 when SubQ answers them. SubQ has retired 1.2.
- The desktop app now runs on a newer Electron, with security fixes from Chromium.
- The home page now says that your mail rules use Jev too. It said before that Jev only runs when you ask, which left the rules out.

### Fixed

- When a teammate answers a mail before you do, the thread now leaves your "Needs reply" list, also when their reply has you in To. Before, it only left when they had you in Cc, and otherwise the list said that your teammate was waiting on you. A teammate is anyone with the same mail domain as you, so this does not apply to shared ones like gmail.com. The thread stays if their reply asks a question, and it comes back when the other person writes again. Raven can't see a reply that leaves you out.
- Raven no longer offers to block a whole shared mail provider under a country ending, like yahoo.co.uk or hotmail.fr.
- A mail no longer goes out twice when your connection drops while it is being sent. Before, Raven sent it again by itself when the first answer got lost. Now it asks once. If the answer never comes, Raven says that the message may have been sent and puts it back in compose, so you can check Sent first. The same goes for Send Later in the desktop app, where the mail could be scheduled twice.
- When you press Send while you are offline, Raven now says that it is waiting for a connection. The mail goes when you are back online, and Cancel gives it back at once.
- "Remind me if no reply" now notices the reply. Before, a reminder you set while writing a mail looked for the wrong message, so it came up even when the person had answered. Reminders you set before this update still have the problem. To fix one, press Done on it and set it again on the mail in Sent.
- Moving or deleting a mail no longer loses it when your mail server refuses. Some mail servers have no "move" command, so the mail is copied first and then removed from its old folder. If such a server refused the copy, for example because the mailbox was full, Raven removed the mail anyway and said it worked. Now it stays where it is.
- When your mail server refuses a move, a delete, a star or a read mark, Raven now tells you and puts the mail back as it was. Before, it looked as if it had worked. The same goes for mail rules and their Undo.
- When the connection to your mail server drops in the middle of a move, a delete, a star or a read mark, Raven now says that it can't know whether it went through, and loads the folder again.
- When the connection drops while a mail rule moves a mail, the Overview counts again the next time it loads. Before, its numbers could stay old for up to 90 seconds.
- On a phone, a mail you just sent now goes out the moment you leave Raven. Before, it waited for the undo time to run out, and the phone could stop Raven before that. The same goes for a message you just archived or deleted.
- The mailbox check in Integrations no longer saves your mail address in Raven's database. Its line in the activity list now says "Mailbox". Lines from older versions keep the address until newer lines push them out.
- The card of your own webhook no longer shows the secret part of a short link. Before, a link like `example.com/hook/<secret>` was shown whole, and saved that way next to the encrypted link. The same goes for Pipedream links, where the secret part is at the start. Links you connected before are hidden on the card too. To clean the saved copy as well, open the card's ⋯ menu, choose Replace URL and paste the same link.
- The mailbox check in Integrations now shows how much of your mailbox is full, and warns when it is nearly full. Before, it always showed 0.
- When your SubQ key works but may not use the writing model, Raven now says that. Before, it told you to replace the key.
- Signing out now also forgets which Overview cards you hid. Before, their tracking, order and flight numbers stayed on the device.

### Security

- A mail with a huge number of HTML tags inside each other can no longer keep Raven's server busy for many seconds. Raven now stops at 1,000 of them, so the rest of such a mail is not shown.
- A small mail that shows the same picture hundreds of times can no longer fill up Raven's memory. Raven stops at 20 MB of pictures, or at the size of the mail if that is more, so a normal mail still shows all of its pictures.
- A mail whose header is broken into many thousands of lines can no longer keep Raven busy for many seconds. Raven does not open such a mail.
- Newer versions of the parts that talk to mail servers. They read a mail server's answers more carefully, so a bad server has fewer ways to slow Raven down.
- Raven now runs on Next.js 16.5.3, which fixes eight security issues in older versions. If you host Raven yourself, update and redeploy.

## [0.24.2] - 2026-12-21

### Fixed

- Desktop app: the attachment viewer and the small pop-up windows (like a file preview) are now centred in the space below the window's title bar. Before, they were centred in the whole window, so in a small window they sat very close to the bar.
- Desktop app: the attachment viewer now opens from the right spot when there is no file chip to grow from, and it fits itself again if the title bar changes while it is open.

## [0.24.1] - 2026-12-21

### Fixed

- Desktop app: the window's title bar no longer covers the top of the triage run. Its name, progress bar and Close button sat under the bar, with only the bottom edge of the button showing. A full-size compose window, the new mail banner at the top and notices also sat a little under the bar. All of them now start below it.

## [0.24.0] - 2026-12-20

### Added

- Swipe on phones: swipe a message to the right to archive it, or to the left to move it to Trash. A short swipe does nothing, and each one shows Undo. You can change what each side does, or turn a side off, in Settings under Mail, Swiping.
- Pull to refresh: on a phone, pull the mail list down to check for new mail.
- Shrink a photo that is too big: when a photo does not fit in a message, Raven now offers to shrink it. One tap makes it smaller and adds it.
- Cancel while sending: the "Sending…" notice now has a Cancel button. It stays there until the mail server has taken your message. If you cancel in time, the message is not sent and comes back in compose. If it had already gone, Raven tells you so.
- With more than one mailbox, the "Sending in…" and "Sending…" notices now show which mailbox the message is sent from, so you can catch a wrong one in time.

### Changed

- Phones with a notch or a gesture bar: Raven now uses the whole screen. The tab bar, the compose window, banners and notices stay clear of the status bar at the top and the bar at the bottom.
- Back on phones and tablets: Back now closes what is open on top first, like the folder list, a dialog, the triage run or Ask, and only then leaves the page. With a draft open, Back folds it into its small pill and keeps your text.
- Mail list on phones: the folder name is no longer cut off. Archive, Trash and the other actions show up after you select a message.
- The star on a message is easier to tap on a touch screen.
- Email fields on phones open the email keyboard and no longer capitalize or correct what you type.

## [0.23.1] - 2026-12-20

### Fixed

- People: the totals on a person's page now always match the bars in its 30-day chart. Before, a message from just before the first day of the chart was counted in the total but had no bar.

## [0.23.0] - 2026-12-20

### Added

- Send later (desktop app): the clock next to Send lets you pick when a message goes out, like in one hour, tomorrow morning or any time you choose. Raven sends it from this computer, so Raven must be running at that time. Closing the window is fine while Raven stays in the tray. If Raven was closed or the computer was asleep, the message goes when Raven next runs and tells you how late it was. If that is more than an hour late, Raven does not send it and asks you first. A message is never sent twice by itself: when Raven cannot tell if a message went, it stops and tells you to check Sent. The Scheduled button on the left shows what is waiting. There you can send a message now, pick a new time, edit it or delete it. Scheduled messages are kept on this computer only. If you sign out, they wait until you sign in again. The web app does not have Send later.
- Packages, flights and bills on the Overview: when a mail in your Inbox is about a package, a flight or a bill, Raven shows a card for it at the top of the Overview. A package card shows if it is on the way or delivered, with the tracking number. A flight card shows the flight, the airports and the departure time. A bill card shows the amount and the day it is due. Each card repeats what the mail says, shows the address the mail really came from, and opens the mail in one click. Raven looks nothing up outside the app and never shows a link from the mail. Cards go away on their own after the flight has left, the package has arrived or the bill is past due. You can hide a card, or turn them all off in Settings, under Appearance.
- Raven bar (desktop app): press Alt+Shift+Space in any app, or
  Option+Shift+Space on a Mac, and a small bar opens on top of what
  you are doing. Type a name to open that person's page or write to
  them. Type a few words to find mail in your Inbox. Type a
  question to ask your inbox. Enter opens your pick in Raven's main
  window. Escape, or a click anywhere else, closes the bar and
  clears what you typed. The bar shows which mailbox it works for.
  A command such as "archive everything from Linear" still shows
  its list in Raven first and waits for you to confirm. You can
  pick another shortcut or turn it off under "Raven bar shortcut"
  in the File menu (the Raven menu on a Mac) and in the tray menu.
  If another app already uses the shortcut, Raven tells you and
  does not take it. If the shortcut does nothing on your Linux
  desktop, use "Open the Raven bar" in the tray menu.
- People: one page for everything between you and one person. Click
  a sender's name in an open email, or open People in the side bar.
  The page shows how much mail went each way, how fast each of you
  replies, what is still waiting on either of you, your reminders
  for them, your conversations and the mail they sent with files.
  It also shows their likely local time, taken from the time zone
  on their last email. Every number says what it covers: the last
  30 days of Inbox and Sent, and the last 14 days for open items. A
  reply time shows how many replies it comes from, and with fewer
  than 2 it shows no time. Newsletters and other automated senders
  get a shorter page. Older mail and other folders are not counted.
  "Search the Inbox" on the page looks for them in the Inbox, and
  in Mail you can pick another folder and search there.
- Triage run: clear your Inbox one email at a time. Press T, or the
  bolt button above the Inbox. Raven shows one email on a full screen
  with a move already picked: Archive, Keep or Reply later. Press
  Enter to take the pick, or E, K, R or # to choose your own. U
  unsubscribes when the sender supports one-click unsubscribe. Z goes
  back one email. Keep marks the email as read, and Reply later also
  stars it. Nothing changes until you press Apply on the
  summary, which shows how many emails you cleared and how long it
  took. After that, Archive, Trash, read and star each have Undo.
  Unsubscribe can't be undone. On a phone you can swipe right to take
  the pick and left to keep. A run takes up to 50 emails, unread
  first.
- You can now tell Ask to do things, not only find them. Type a
  command like "archive every promotion older than two weeks",
  "trash receipts from Stripe", "star everything from Maya" or "mark
  all newsletters as read". Raven shows you the list of mail it would
  change first. Nothing changes until you press the button, or press
  Enter in the empty Ask box. You can leave any row out with the X
  next to it. It works on mail in your Inbox, mostly from the last 30
  days (a topic can reach older mail), up to 200 at a time, and it
  tells you when more mail matched. Every command has Undo. It can't
  follow "except" or "not" yet, and it tells you so and changes
  nothing.
- When a command is about a sender or a kind of mail, the list has a
  Make this a rule link. It opens the rule editor with the words and
  the action filled in, so the same thing can happen to new mail. You
  still preview the rule there before you save it.
- Ask now understands "older than", as in "receipts older than a
  week".

## [0.22.0] - 2026-12-17

### Added

- Messages with web links now have a Links button under the date and
  time that opens a right-side panel of every link in the message, in
  the order they appear, so
  you can inspect destinations and copy any link in one click for
  another browser. When the window is wide enough the panel sits beside
  the message instead of over it, and closing it puts keyboard focus
  back on the Links button. You can turn it off in Settings, under Mail.
- Click your email address at the bottom of the Mail sidebar to copy it
  to your clipboard.
- The new mail pop-up now has Mark as read and Trash buttons, so you
  can deal with a message without opening it. If more mail is waiting,
  the next one shows up. Trash has Undo, the same as in the list. It
  works for mail from your other mailboxes too.

### Fixed

- Hover hints on the desktop window's menu button and in the Links panel
  now use Raven's own tooltip instead of the browser's default one.
- New mail notifications now go away once you read the message. Before,
  they stayed in the Windows notification panel even after you opened
  the mail. Reading it in Raven, marking it as read, trashing it, or
  reading it on another device all clear it now. From another device it
  goes at Raven's next mail check.

## [0.21.1] - 2026-12-09

### Changed

- With Inbox tabs on, the Inbox now opens on All, so you see every
  thread first. Important and the other tabs are one click away.

### Fixed

- In compose, the To, Cc and Bcc boxes no longer jump to a second line
  after you add an address. You keep typing on the same line, next to
  the address, and the box only moves down when a long address needs
  the room.
- On the sign-in page on a computer, a long form (like Custom IMAP /
  SMTP) now scrolls inside its card. The rest of the page stays still.

## [0.21.0] - 2026-12-04

### Added

- You can now sign in to more than one mailbox, like personal and
  work, and switch between them without signing out. Open the account
  menu (your initials) and choose Add a mailbox. Switch from the same
  menu, with Alt+1 to Alt+9, or from the command palette. You can have
  up to 5.
- Each mailbox keeps its own message in compose. Switch away while you
  write and it is still there, files and all, when you come back. With
  more than one mailbox signed in, compose shows which address the
  message leaves from.
- You can sign out of one mailbox and stay signed in to the others.
- A mailbox you add gets your own Jev and SubQ keys, so you don't
  paste them again.
- Raven now checks every signed-in mailbox for new mail, not only the
  one on screen. When mail lands in another mailbox, the pop-up names
  that mailbox. Click it and Raven switches there and opens the
  message.
- The account menu shows how many unread messages each of your other
  mailboxes has. A dot on the menu button means new mail came in to
  one of them.
- Desktop app: with more than one mailbox signed in, a new-mail
  notification says which mailbox the mail is for. Click it and Raven
  opens the message in that mailbox.
- Your rules now run on new mail in every signed-in mailbox, not only
  the one on screen.
- Raven in the browser can now show a notification from your computer
  when new mail comes in and you are in another tab or app. Turn on
  Desktop Notifications in Settings, under Notifications, and say yes
  when the browser asks. Click a notification to open the message.
  Raven has to stay open in a tab, and it keeps checking for mail
  while the tab is in the background.

### Fixed

- On the sign-in page, picking Custom IMAP / SMTP no longer makes the
  form spill out of its panel. The page now grows and scrolls so the
  whole form fits.

## [0.20.0] - 2026-12-04

### Added

- If you run your own Raven: mail requests now say where their time
  went. Open the browser's Network panel, click a mail request and look
  at its Timing tab. You'll see how long the sign-in to your mail
  server, the folder, the fetch and the rest each took.

### Changed

- Opening an unread message is lighter now. Before, marking it read
  made Raven load every page of the list again, and the folders too.
  The message you had just opened could end up waiting behind them.
  Now the list stays as it is, and the folder counts refresh once,
  3 seconds after your last change. Adding a star works the same
  way.

## [0.19.2] - 2026-12-03

### Fixed

- In the desktop app on Windows and Linux, tooltips near the top of the
  window, like the one on **buy me a coffee**, opened under the window's
  title bar and were cut off. They now open below the button when there's
  no room above. Menus and pickers keep clear of the title bar too.
- Raven now really checks a SubQ key before it saves it. Before, the
  check used a SubQ page that answers for any key, so a mistyped key
  was saved without a word.
- A saved key no longer shows **Refused** just because Raven couldn't
  reach the provider for a moment. It says **Not checked**, keeps using
  the key and checks again soon. **Refused** now only means the provider
  said no.

## [0.19.1] - 2026-12-03

### Changed

- In the desktop app, the **Restart to update** tooltip now tells you
  what the update brings and how many fixes it has. It also tells you
  that Raven updates by itself the next time you quit, so you don't
  have to restart right away.
- A saved Jev or SubQ key now shows in Settings → Account as dots and
  its last four characters, with a dot that says if the key works.
  Click **Replace** to paste a new one, or press Escape to keep the old
  one.
- The calendar button on the Overview has a tooltip. It says how many
  recent meeting invites you have and what a click does.

### Fixed

- What's New showed `**` marks around words and ran short lists
  together into one block. Bold words and lists now show properly.

## [0.19.0] - 2026-12-03

### Added

- **SubQ** is now a second engine next to Jev. SubQ Snap can answer
  Ask, Deep triage and your rules. Your own keys come first, then this
  Raven's keys, and Jev comes before SubQ each time. So your own SubQ
  key answers even when this Raven has a Jev key. Raven shows which
  engine answered, so you may now see "Ask SubQ". You can save your own
  SubQ key in Settings → Account.
- Writing help, if you save your own SubQ key. SubQ Savant writes it
  while you watch, with a soft wash of color as the first word
  appears. Raven never sends anything for you.
  - **Summarize** in the email reader tells you what the conversation
    is about, plus a to-do list with any deadlines. Click its title to
    fold it down to one line. When you come back to that email later,
    the summary waits for you folded.
  - **Draft** in a reply writes the reply. Pick a tone (short, friendly
    or formal), add what it should say if you want, then insert it and
    edit it.
  - The **note** button on the Overview's daily brief turns today's
    brief into a short paragraph.
- Writing help only ever uses your own key, never the server's.

### Fixed

- Scrolling inside a card, like the daily brief's note, no longer hides
  the Ask button. Only scrolling the page itself does.

## [0.18.5] - 2026-12-02

### Fixed

- After you open an email, the Back button (on your mouse, keyboard,
  browser or phone) now takes you back to the email list. Before, it
  skipped the list and took you to the page you were on before Mail,
  often the Overview.

## [0.18.4] - 2026-12-01

### Fixed

- On Windows, Raven now closes properly when you shut down, restart
  or sign out. Before, Windows cut it off mid-way, which could lose
  the last changes to its local data. You may see Raven for a moment
  in the list of apps Windows is waiting for.

## [0.18.3] - 2026-12-01

### Fixed

- Raven no longer signs you out 14 days after you sign in. Before,
  it did that even if you used it every day. Now you stay signed in
  while you use it, and it only signs you out if you don't open it
  for 14 days.

## [0.18.2] - 2026-11-29

### Fixed

- On Windows, Raven now shows up when you click an email link and
  Windows asks which app to open it with. Before, Raven only showed
  up there after you chose "Use Raven for email links". Raven still
  only opens email links if you pick it.

## [0.18.1] - 2026-11-27

### Fixed

- In Settings, switching Reduce Motion from Reduce back to System
  made the highlight jump in from below the buttons before it slid
  into place. It happened when you held the mouse button for a
  moment, which most clicks do. Now it slides straight across.

## [0.18.0] - 2026-11-27

### Added

- The first time the weather shows on the Overview, Raven asks how
  you want the temperature, like "28°C or 83°F?". Click the one you
  read. You can change it any time in Settings, under Appearance,
  in the new Temperature setting.

## [0.17.1] - 2026-11-27

### Fixed

- Some links inside an email, like an "Unsubscribe" link at the
  bottom of a newsletter, opened a second Raven window instead of the
  sender's page. These links did not say where they go, so Raven
  pointed them back at itself. Now they do nothing when you click
  them. Links that give a full web address still open in your
  browser.

## [0.17.0] - 2026-11-24

### Added

- In Junk, there is now a "Not spam" button. It sits in the toolbar
  of an open message and in the list toolbar when you select mail.
  It moves the mail back to your Inbox, and you can undo it. Raven
  also tells your mail provider the mail is not spam, so its spam
  filter can learn from it.

## [0.16.0] - 2026-11-21

### Changed

- The desktop app has a new start screen. It shows the raven and
  three steps: waking up, opening your mail store, getting your
  overview ready. The steps follow what Raven is really doing, not
  a timer. It opens in the theme you used last time. If the start
  is slow, it tells you.
- The desktop app now reads its files several at a time while it
  starts. Before, it opened about 2,400 files one by one, and on
  Windows the virus scanner checked each one first. That made the
  first start of the day take 15 to 23 seconds. This should make
  it a lot shorter.

## [0.15.0] - 2026-11-18

### Added

- The desktop app has a new Check for updates button. It's in
  Settings, under About. Click it and Raven looks for a new version
  right away, and tells you what it found in the same place. If
  there is one, you see the download, then a Restart to update
  button. Raven still looks by itself every 6 hours.
- You can now arrange the Overview page the way you like. Press
  Edit board. Drag a card to move it. Drag its bottom-right corner
  to make it bigger or smaller. The X takes a card off the board,
  and Add card puts it back. On a phone or tablet, drag a card by
  the handle at its top right, so your finger can still scroll the
  page. With a keyboard, Tab to a card's handle, then press the
  arrow keys to move it, or Shift and the arrow keys to resize it.
  Raven saves every change by itself, with one board for each
  mailbox. On the web, your board follows you: sign in on another
  device and it's there. The desktop app keeps it on that
  computer. If you're offline, the change stays on your device and
  Raven sends it when it can. Phone, tablet and computer screens
  each keep their own arrangement. Reset brings the original board
  back, and you can undo it. The greeting and the Follow-ups strip
  stay at the top.

## [0.14.0] - 2026-11-18

### Added

- You can now paste a screenshot, or any image you copied, into a
  message with Ctrl+V (Cmd+V on a Mac). The image shows up inside
  the text, so the person you write to sees it right there. It
  works whether your cursor is in To, in Subject or in the message.
  You can also drop an image onto the message, or use the new
  Insert image button next to the link button. Other files you
  paste or drop are attached as files.
- An image in a message comes back when you undo a send, undo a
  discard, or reopen a saved draft.

### Fixed

- A message with files bigger than about 700 KB used to get stuck
  on "Sending…" and never go. Now the files in one message can add
  up to about 18 MB in the desktop app and on a Raven you host
  yourself, and about 3 MB on the hosted website. If a file is too
  big, Raven tells you right away and does not try to send.
- Dropping a file next to the compose window no longer makes the
  browser leave Raven and lose your message.
- Picking the same file twice in a row with Attach files now works
  the second time.

## [0.13.0] - 2026-11-11

### Changed

- In the desktop app on Windows and Linux, the window's title bar now
  matches Raven's theme: warm paper in light mode, deep teal in dark
  mode, and the minimise, maximise and close buttons change with it.
  The menu button at its left opens the File, Edit, View and Window
  menus.

### Fixed

- The big headline on the home page now shows up right away. It
  still fades in letter by letter, but it no longer stays blank
  until the page's scripts load, which could take many seconds on
  a slow phone. Search engines and screen readers now read it
  once, not twice. With Reduce Motion on, it shows at once.

## [0.12.0] - 2026-11-03

### Added

- You can now choose which kinds of mail you hear about when they
  arrive. In Settings, under Notifications, pick from Important,
  Updates, Newsletters, Receipts, Promotions and Social. Only those
  get the pop-up, and the notification in the desktop app. All of
  them are on at first, so nothing changes until you turn some off.

### Fixed

- Choosing your city for the weather now also works with a state
  code after the city, like "Austin TX", "Vancouver BC" or
  "Sydney NSW". And when it has to search again, it waits about 8
  seconds at most, not 16.

## [0.11.0] - 2026-11-02

### Changed

- On desktop, new versions now show up in a small button at the top
  of the mail and overview pages, not in a pop-up. It shows the
  download, then "Restart to update". When Raven is hidden in the
  tray, you get a notification instead.

### Fixed

- Choosing your city for the weather now works when you add the
  country or state after the city, like "Kaduna Nigeria" or
  "New York, USA". Before, these found nothing.

## [0.10.1] - 2026-11-01

### Fixed

- The "What's new" card no longer runs off the top and bottom of a
  small window. Its list of changes scrolls, and the title and buttons
  stay on screen.

## [0.10.0] - 2026-11-01

### Added

- Raven now has a desktop app for Windows, macOS and Linux. It's the
  same Raven, running on your own computer. Your integrations, rules,
  blocked senders and reminders are kept in a small database inside
  the app, so there's nothing to set up. These first builds aren't
  signed yet, so your computer will warn you the first time you open
  Raven. The README shows what to click. It tells you when a new
  version is out.
- On desktop, Raven now checks for new versions by itself, when it
  starts and every 6 hours. You can also pick "Check for updates…" in
  the File menu (the Raven menu on a Mac) or in the tray menu. On
  Windows and with the Linux AppImage, Raven downloads the new version
  in the background and asks you to restart. If you pick Later, it
  updates the next time you quit. On a Mac and with the Linux .deb
  package, Raven tells you a new version is out and opens its download
  page. You install it over the old one.
- A link to Raven can now start a new email for you. Put an email
  link after `?compose=`, like `/mail?compose=mailto:sam@example.com`,
  and Raven opens a new message with the address, subject and text
  filled in. If you have unsaved changes in the message you're
  writing, Raven asks first.
- On desktop, Raven can now open the email links you click in other
  apps. Turn on "Use Raven for email links" in the File menu (the
  Raven menu on a Mac) or in Settings. On Windows, this opens the
  Windows default apps page, and you pick Raven there, because
  Windows doesn't let apps make themselves the default. Raven never
  takes over email links unless you ask. `raven://` links now open a
  message or the overview in Raven, even when it's closed.
- On desktop, the links in emails and briefs you share to Slack,
  Discord or a webhook now open the message in your Raven app. They
  go through a small page on raven-mail.vercel.app that hands the
  link to Raven. If you don't have the desktop app, that page shows
  where to get it.
- On desktop, Raven now opens where you left it, at the same size,
  and maximized if it was. If that screen isn't plugged in anymore,
  it opens on your main screen.
- On desktop, Raven now tells you when you're offline. It checks if
  it can reach your mail server, so the notice shows when your
  internet is down.
- You can now type your city to get the local weather. On desktop
  this is the only way, since the desktop app can't use your
  location. On the web it shows if you said no to sharing your
  location.
- Before the desktop app updates its database, it now saves a copy.
  If the database won't open after that, Raven offers to go back to
  the copy.
- On desktop, closing the window now keeps Raven running, so it
  can still check your mail. On Windows and Linux, open it again
  from the tray icon. On a Mac, click Raven in the Dock. To quit,
  use Quit Raven. If you'd rather it closes for good, turn off
  "Keep running when the window is closed". It's in the tray menu
  and the File menu (the Raven menu on a Mac).
- On desktop, Raven now shows a notification when new mail comes
  in and you're using another window. Click it to open the message.
  You can turn this off in Settings, under Notifications.

## [0.9.0] - 2026-10-30

### Changed

- The weather under the date on the Overview is now the real weather
  where you are, with the temperature. Before, it was Raven's "inbox
  weather" score, which said "Rain" when you had mail waiting, not
  when it was raining. That score still has its own card further down.
  Where Raven can't tell where you are, you can tap "Show local
  weather" to share your location once. Raven rounds it to about 1 km,
  keeps it on your device, and only uses it to look up the weather.
  Don't want Raven to use your location at all? Turn off Local Weather
  in Settings, under Appearance. That also forgets a location you
  shared, and so does signing out.

## [0.8.0] - 2026-10-30

### Added

- Images and videos in attachments now open in a bigger viewer.
  Zoom in with the + and − buttons, a double-click, Ctrl + scroll or
  a pinch, then drag to look around. Use the arrows or the ← and →
  keys to go through every image and video in the email or draft. If
  one file won't load, you can still move on to the next.
  A file you've opened once opens right away the next time, without
  downloading it again. The viewer opens at the same size every time,
  even for a small image, and doesn't jump smaller when a file appears.
  It only gets bigger to fit a very wide or tall file.
- If you're writing a message with changes that aren't saved and you
  open another draft, start a new message or reply, Raven now asks
  first. You can save it to Drafts and go on, go on without saving,
  or keep writing. Before, your changes were lost without a warning.

### Changed

- Attachments load faster. Raven now gets a file from your mail server
  in fewer, bigger pieces, so a large photo needs far fewer trips. When
  you rest the pointer on an image or video, or press it, Raven starts
  loading it before you click, so it often opens right away.
- Files in an email you just opened now open almost at once. Opening
  the email already brings its files to Raven, so Raven keeps them for
  a few minutes instead of asking your mail server for them again.
  Signing out clears them.
- Mail fails less often on a slow connection. When your mail server
  doesn't answer, Raven stops waiting after 8 seconds and tries once
  more, instead of waiting 20 seconds and showing an error. A wrong
  password still fails at once.
- Kage is more honest about how sure it is. When nothing in an email
  fits a category, it used to say about 68% for "Other". Now it says
  under 50%, so a low number means Kage is really guessing.
- Kage now gets a second opinion from Raven's simple word rules. When
  they agree with Kage, on a question or on an email's category, Raven
  shows the higher of the two scores. The word rules never overrule Kage.
- Kage now looks at who sent an email. A person's address, a no-reply
  or marketing address, a "Re:" in the subject, and a question for you
  all count now. On our test emails, Kage put 82% in the right inbox
  category, up from 76%. And your rules stopped catching mail from
  people by mistake: 5 wrong matches on our test set went to 0.
- When you ask "unread invoices" or "how many receipts this month",
  Kage now finds your receipts. Before, it gave you a summary of unread
  mail. Words like "unread", "new", "how many" and "this week" no
  longer win over what you're looking for. Kage got 92% of our test
  questions right, up from 86%.
- Kage mixes up fewer words. "news" is not "new" anymore, "lately" is
  not "late", a signed lease is not a sign-in, and a pull request is
  not someone asking you for something.
- The % Kage shows next to your question is now closer to how often it
  is right. It got 92% of our test questions right but said about 84%.
  Now it says about 90%. The answers are the same.
- Kage now reads how urgent an email is as a scale, from "can wait" to
  "do it now". Marketing mail that shouts "URGENT" or "final notice"
  no longer shows up when you ask what's pressing. On our test emails,
  wrong "pressing" picks went from 3 to 0. Kage also puts urgent mail
  above calm mail more often than Raven's simple word rules do.
- If Jev is slow or down, Ask now waits about 3 seconds for it, then
  Kage answers. Before, you could wait up to 16 seconds. Deep triage
  runs in the background, so it still gives Jev more time.
- Settings now shows how many times Kage had to answer because Jev
  failed, and why it failed last time. For example, TypeSafe refused
  the key, or Jev took too long. So a broken key doesn't go unnoticed
  anymore.

## [0.7.0] - 2026-10-30

### Added

- When your Inbox is split into tabs, there is now an All tab before
  Important. It shows every message in one list, whatever tab it
  belongs to.
- When you lose your connection, a small banner at the top says
  you're offline. When you're back, Raven loads your mail again by
  itself.

### Fixed

- If a refresh fails, the mail you already had on screen now stays.
  Before, an error took over the whole list.
- A folder or message you open while offline now says it's waiting
  for a connection, instead of loading forever.

## [0.6.3] - 2026-10-30

### Fixed

- Clicking an email address link inside a message now opens a new
  message in Raven, with the address filled in. Before, it asked
  Windows or your browser which app to use.

## [0.6.2] - 2026-10-25

### Removed

- The Newsletters and "When people write" cards are gone from the
  bottom of the overview. The Review button on the threads card now
  asks Jev which newsletters you never open.

### Fixed

- The "Write your message" hint no longer sits on top of the "1." or
  bullet when you start an empty message with a list or a quote.

## [0.6.1] - 2026-10-25

### Added

- The file preview has an "Open in new tab" button, for when you want
  the file bigger or next to your mail.

## [0.6.0] - 2026-10-25

### Changed

- Clicking a file now opens a preview on the page, not a new tab. This
  works in mail you read and mail you write, drafts too. Pictures, PDFs,
  audio, video and text show in the preview, with a button to download
  them. Other files still download. In mail you receive, files over 25 MB
  download instead. On phones, a PDF shows an "Open in new tab" button.

### Fixed

- In Drafts, the draft you have open is now marked in the list, like an
  open message in other folders.
- Clicking the draft you already have open no longer loads it again. Your
  edits and files stay as they are, and if the window is minimized it
  opens back up.
- Clicking several drafts quickly now opens the last one you clicked.
  Before, a slow draft could open on top of the one you picked after it.

## [0.5.0] - 2026-10-25

### Added

- You can open the files attached to a message you're writing, drafts
  included. Click a file's name: pictures, PDFs, audio, video and text
  open in a new tab, and other files download. Code and web files like
  XML or HTML open as plain text, so nothing in them can run.

### Changed

- The window where you write a message is now frosted glass. You can
  see a soft blur of your mail behind it, with a light glow in the top
  corner. If you turn on Reduce Transparency, it stays solid.
- Hover hints across the app now use Raven's own tooltip instead of the
  plain browser one. They show up faster and match the rest of the app.
  In the editor toolbar, one hint slides from button to button and shows
  the shortcut key.

## [0.4.3] - 2026-10-24

### Fixed

- Ask now shows the name of the engine that really answers. Raven
  checks your Jev key with TypeSafe before the page loads. If the key
  doesn't work, the panel, the Ask buttons and the home prompt say
  Kage, and Settings tells you TypeSafe isn't accepting the key.
- Ask answers faster when your Jev key doesn't work. Raven goes straight
  to Kage instead of waiting for TypeSafe to fail first.

## [0.4.2] - 2026-10-24

### Fixed

- Force dark now works on emails that only say they support dark
  mode, like the ones from Loom and Atlassian. Before, Raven trusted
  them and showed them white. Now Raven checks if the email really
  turned dark, and makes it dark itself if it didn't.

## [0.4.1] - 2026-10-24

### Changed

- When the inbox tabs don't all fit, you can now scroll through them
  with your mouse wheel. Just point at the tabs and scroll.

## [0.4.0] - 2026-10-23

### Added

- Bright emails like newsletters no longer flash white in the dark
  theme. Raven now makes them dark too, and keeps pictures in their
  real colors. Emails that come with their own dark look use it. A
  Force dark button next to Unsubscribe turns this off or on again,
  for when a logo is hard to see. You can also change it in Settings,
  under Mail, Dark Emails.

### Changed

- The selected inbox tab (Important, Updates and the rest) no longer
  sits on a filled background. Its colored text is enough to show which
  tab you are on.

## [0.3.0] - 2026-10-23

### Added

- Ask Jev and Deep triage now work without a Jev key. Raven has its own
  built-in engine, Kage, that answers the same questions on your server,
  with no account and no cost. If your Jev key stops working, Kage steps
  in instead of plain keyword rules. Answers and badges say "Kage" when
  Kage answered. Without a key, the Ask button and the Ask row in the
  Ctrl+K menu say "Ask Kage", so you always know who is answering.
- The floating Ask Jev button has a new frosted glass look. It now fades
  away while you scroll down a page and comes back when you scroll up or
  reach the top. You can hide
  it for good in Settings → Appearance. The Ask button in the side bar
  still opens it.
- A "buy me a coffee" button now sits in the top-right corner of the
  Overview and Mail top bars, if you'd like to support Raven.
- You can now download attachments straight from Raven. Click a file
  under the message header to save it. Files always download and never
  open inside Raven, so a harmful file can't run in your mailbox.
- Open a message in your Drafts folder to pick up where you left off. It
  opens in the compose window with its recipients, subject, text and
  files, ready to edit and send.
- Discarding a draft now offers Undo, in case you clicked by mistake.
- Archive, Move to Trash and Move to Inbox can now be undone, for one
  message or many. The message leaves the list at once, and Undo puts
  it back in the same place, still selected. Press Ctrl+Z (⌘Z on a Mac)
  to undo the last one. You set how long you have in Settings → Mail.
  If you close the tab before the time runs out, the action still
  goes through.
- New keys for the open message: E to archive, # to move to Trash, S to
  star, Shift+U to mark unread, R to reply, A to reply all and Shift+F
  to forward. Archive and Trash can be undone. They never fire while
  you type or while a menu, panel or the compose window has focus, they
  work with Caps Lock on, and they follow the Single-Key Shortcuts
  setting. See them all in Settings → Keyboard.
- Conversations: replies now group into one row in your mail list, with
  the people in it and how many messages it has. Open it to see the
  earlier messages above the newest one, including your own replies
  from Sent. Click any of them to read it in place. Archive, Trash and
  read or unread act on the whole conversation in that folder, and J
  and K move from one conversation to the next. Search results still
  show one row per message. Turn it off in Settings → Mail →
  Conversations.
- Undo Send: after you press Send, the compose window closes and you
  get 10 seconds to take the message back. Undo opens it again with
  everything you wrote and attached. Pick 5 to 30 seconds, or Off, in
  Settings → Mail. Starting another message sends the waiting one right
  away. If you try to leave while a message is waiting, Raven
  asks first. If you close the tab anyway, the message isn't sent, and
  it opens again in compose the next time you visit.
- Signatures: write one in Settings → Mail and Raven adds it under each
  new message, and above the quoted message when you reply or forward.
  You start typing above it. A draft you open again keeps the one it
  has, so you never get two. Your signature is saved on this device
  only.
- To, Cc and Bcc now suggest people as you type, picked from who you've
  written to and heard from in the last 30 days, most recent and
  frequent first. Use the arrow keys and Enter, or click. Each address
  becomes a chip you can remove, and pasting a list adds them all.
  Backspace in an empty box takes the last one back to edit. An address
  that doesn't look right turns red, and Send tells you which one.
- Formatting in compose: bold, italic, bulleted and numbered lists,
  links, quotes and code, from the bar under the text or with the usual
  keys (Ctrl+B, Ctrl+I). Markdown works too: type **bold**, "- " for a
  list or "> " for a quote. Every message also goes out as plain text,
  with list markers and link addresses kept, for mail apps that don't
  show formatting.
- Inbox tabs: Important, Updates, Newsletters, Receipts, Promotions and
  Social, each with its unread count. Mail from people, and anything
  that doesn't fit a tab, stays in Important. A quiet tab loads more
  mail by itself until it has enough to show. J and K stay inside the
  tab you're in. Pick which tabs show, or turn them off, in Settings →
  Mail. Search and other folders aren't split.
- A command menu: press Ctrl+K (⌘K on a Mac) anywhere to compose, go to
  any folder or page, open a settings section, switch between Ember and
  Nebula, search your mail, or act on the open message. Each action
  shows its key. Type a question and the top row asks Jev.
- Unsubscribe from a mailing list right from the message. When a
  newsletter supports it, an Unsubscribe button shows under the subject.
  After you confirm, Raven asks the sender to take you off the list, with
  no page to visit. If the sender only offers a web page or an email,
  the button opens their page or writes the email for you.
- Block a sender from the ⋯ menu on any message: just that address, or
  everyone at a company's domain. Their mail leaves your Inbox at once,
  and Undo brings it back. Search still finds it. See and unblock
  everyone in Settings → Mail → Blocked senders. Blocking needs a
  database (DATABASE_URL), since your list is saved to your account.
- Follow-up reminders: ask Raven to remind you if no one replies. In
  compose, click the bell and pick 1 day, 3 days, 1 week or a time of
  your own. You can also set one from the ⋯ menu on a message in Sent,
  or from the bell next to anyone under "Gone quiet" on the Overview.
  When the time comes and no reply has reached your Inbox, a reminder
  pops up, and the Overview lists it under Follow-ups, with Done, Snooze
  1 day and Open thread. If they reply first, the reminder goes away on
  its own. Raven checks while it's open. If your mail server is slow,
  Raven stops looking for replies after 10 seconds and shows the rest
  anyway, so your reminders never get stuck. Reminders need a database
  (DATABASE_URL), since they're saved to your account.
- Rules in plain words: in Settings → Rules, say which mail a rule is
  for, like "receipts and invoices from shops", and pick one thing to
  do: move it to a folder, archive, star, mark read or move to Trash.
  Preview a rule on your last 50 messages before you save it. The
  preview weighs it against your other rules, as a real run does, and
  tells you when another rule fits a message better or comes first. Rules run
  on new mail while Raven is open, and when you click Run rules now (it's
  in the Ctrl+K menu too). Jev decides, or Kage, Raven's built-in engine,
  when there's no key. A rule only acts when it's sure, and Trash asks
  for more. Mail from people you write to is never moved, archived or
  trashed by a rule. Recent activity shows what each rule did and how
  sure it was, and moves can be undone there. Start a rule from the ⋯
  menu on any message. Rules need a database (DATABASE_URL).
- The "not found" page now glows with the same gold aurora as the
  bottom of the landing page.
- A refresh button now sits beside the folder name above your mail list.
  It checks for new mail right away, and spins while the list syncs.

### Changed

- Ctrl+K (⌘K) now opens the command menu instead of going straight to
  Ask Jev. Press Enter on the first row to ask Jev, or type your
  question first. The Ask Jev button in the side bar still opens it
  directly.

### Fixed

- The "Message sent" notice now goes away on its own after a few
  seconds. Before, it stayed on screen until you closed it.
- A name with a comma in it, like "Chen, Maya", no longer splits into
  two recipients when you reply all, reopen a draft or send. Raven used
  to drop such names from a reopened draft; now it keeps them.
- An avatar for a name that starts with an emoji now shows the emoji
  instead of a broken character.
- A message with another email attached to it now shows the paperclip
  and counts toward attachment storage on the Overview. Before, an
  attached email that held only text was missed.
- Saving a draft more than once no longer fills your Drafts folder with
  copies. Each save replaces the last one. Sending or discarding a saved
  draft removes it from Drafts, and Bcc is kept when you save.
- The Overview no longer scrolls sideways on wide screens. The Daily
  brief's "Deep triage" button, a long subject, or a long suggestion
  typing out in the "need help?" box could push the page wider than
  the window. Long subjects now wrap and the buttons stack when the card
  is narrow.
- The highlight on the selected tab no longer jumps up or down the
  screen when the page gets shorter as you switch. It now slides
  straight to the tab you picked, on the Overview cards, in Settings,
  in the Export panel and on the mail folder list. It also stays put
  when something above it grows or shrinks while the page updates.
- Emails with images no longer open squashed into a thin strip with
  their own scrollbar. The message now opens at its full height right
  away, instead of waiting for every image to finish loading.
- The Reply and Forward buttons no longer push the close button off the
  edge when the message pane is narrow. If they don't fit beside the
  other tools, they move to their own row just below, labels and all.

### Security

- Raven now runs on Next.js 16.4.0, which fixes seven security issues in
  older versions. Two of them could let a visitor poison the cached home
  page on a self-hosted copy. If you host Raven yourself, update and
  redeploy.

## [0.2.0] - 2026-10-13

### Added

- Raven is now open source under the AGPL-3.0 license. Find the code
  from Settings → About or the link at the bottom of the home page.
- Use your own TypeSafe key for Jev. Paste it in Settings → Account and
  Ask Jev and Deep triage run on your TypeSafe account. Raven checks the
  key before saving it, keeps it encrypted with your sign-in, and forgets
  it when you sign out.
- A Settings page. Open it from the gear in the side rail, the account
  menu, or `Ctrl`/`⌘` + `,`. Every change applies right away and is
  remembered on this device. Search it with `/`, and each changed
  setting shows a dot with its own reset button.
- Appearance settings: theme, a bigger size for everything, tighter message
  spacing, less motion, and fewer see-through panels.
- Mail settings: load images automatically, load messages early, and
  choose how long you have to undo a delete (5 to 30 seconds).
- Sync settings: check for mail when you come back to the tab, choose
  how often Raven checks, and turn off saving mail on this device.
  Clear Saved Mail wipes what's stored here.
- Turn off one-key shortcuts like C, J and / if you type into the app
  by accident. The full shortcut list lives in Settings.
- A pop-up when new mail arrives, with the sender and subject. Click it
  to open the message. Pick its corner in Settings.
- A welcome tour that walks you through Raven in about a minute, read
  aloud in an American or British voice. Pick the voice on the first
  step or in Settings → Tour & Voice, where you can also turn the voice
  off or take the tour again. Your progress and voice follow your account
  to other devices.
- What's New: after an update, a card lists what changed. The full
  changelog opens from the account menu or Settings → About.

### Changed

- Settings are written in plain English.
- The home page fits phones better. The section markers no longer
  cover the cards, and the Overview demo uses the full screen width.
  The Ask Jev demo is shorter on phones: each answer shows its top two
  emails and stats with tighter spacing and smaller text, the suggested
  questions sit in two rows you can swipe, and the keyboard shortcut
  hint is hidden. The Overview demo leaves out Threads radar on phones,
  and the footer drops its tagline there.
- On phones, the Orbit sender list starts with the top 5 senders instead
  of 8. "Show all" still opens the full list.

### Fixed

- Mail mix no longer draws two numbers on top of each other when two
  kinds of mail have almost the same count.

## [0.1.0] - 2026-09-25

### Added

- Raven: sign in to any IMAP mailbox and read, search, reply, archive
  and delete. Gmail, Yahoo, iCloud and Fastmail presets ask for an app
  password and link to where you make one.
- Overview: a dashboard built from your last 30 days of mail — what
  needs a reply, what you're waiting on, reply debt, inbox weather,
  volume, the mail mix, a daily brief, arrival rhythm, and Orbit, a map
  of who writes to you most.
- Ask Jev: ask about your mail in plain words. Answers come from your
  own emails, with the evidence, how sure Jev is, and what it searched.
- Integrations: send mail to Slack, Discord or a signed webhook, and
  export a folder as an .mbox file that resumes if interrupted.
- Two looks, Ember and Nebula, with a theme toggle in the side rail.
- Drag the line between the message list and the reader to resize them.
  Double-click resets it. Wide view (F) hides the list; your layout
  stays put across reloads.
- Neighbouring messages load ahead of time, so next/previous and J/K
  open instantly without marking anything read.
- Remote images in emails are blocked until you allow them.

### Fixed

- Signing in no longer crashes on the hosted app.
- Sign-in errors say what went wrong — app password needed, wrong
  password, server unreachable, and so on — and which side (receiving
  or sending) failed. The form keeps what you typed, and the password
  field has a show/hide button.
