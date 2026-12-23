# Install Raven on an Android phone

**The app is still being tested. There is no release to download yet.** This guide is for the first one. It will be on the [Releases](https://github.com/kleenpulse/raven-mail/releases) page.

## Before you start

- Android 8 or newer.
- "Android System WebView" version 111 or newer. If yours is older, Raven tells you and opens the page to update it.
- The app password of your mailbox. The [README](../README.md#providers) says which providers need one.

Know this first: the app shows a Raven server. **On a server that someone else runs, your mail password passes through that server.** It is kept sealed on your phone, and the server opens it each time it reads your mail. If you don't want that, run your own server and enter its address on the first screen. The [privacy page](https://raven-mail.vercel.app/privacy) has the details.

## 1. Download two files

From the newest release, download:

- `Raven-<version>.apk`, the app
- `SHA256SUMS.txt`, the checksums

Take them from the Releases page only. Don't install a Raven APK that someone sent you.

## 2. Check the file

The checksum shows that the file is complete and is the one from the release. The easiest way is on a computer, before you copy the file to your phone.

**Windows** (PowerShell):

```powershell
Get-FileHash .\Raven-<version>.apk
```

**macOS:**

```sh
shasum -a 256 Raven-<version>.apk
```

**Linux:**

```sh
sha256sum Raven-<version>.apk
```

Compare the result with the line for that file in `SHA256SUMS.txt`. Capital letters don't matter. If they are not the same, delete the file and download it again.

## 3. Install it

1. Open the APK on your phone.
2. Android asks if the app you opened it with (your browser or your file manager) may install apps. Allow it.
3. Tap **Install**. Google Play Protect may warn you, because the app is not from the Play Store.
4. Go back to that permission and turn it off again. You don't need it until the next update.

Google is adding a check of who made an app. It is planned for more countries in 2027 ([Google's page about it](https://developer.android.com/developer-verification)). Raven is not registered for it yet, so in some countries Android may refuse the app.

## 4. First start

1. Choose **Continue** for the public Raven server, or **Use my own server** and enter its address. It must start with `https://`.
2. Sign in to your mailbox. The app and your browser don't share a sign-in, so do this even if you use Raven in Chrome.

To pick another server later, open **Settings**, then **About**, and tap **Change server**. You can also hold your finger on Raven's icon and choose it there, which works even when the server doesn't answer. Your settings belong to one server, so choose them again after a change, **Hide on Lock Screen** too.

## 5. Turn on notifications

In Raven, open **Settings**, then **Notifications**, and turn on **Phone Notifications**. On Android 13 and newer, Android asks you once to allow them. On older versions the switch may be on already.

Raven looks for new mail about every 15 minutes while it is closed. Android may wait longer to save battery.

The notification shows the sender and the subject. To keep it off a locked phone, turn on **Hide on Lock Screen** in the same place.

### If they come very late, or not at all

1. Open your phone's **Settings**, then **Apps**, then **Raven**.
2. Tap **App battery usage** and turn on **Allow background usage**. If you can choose, take **Unrestricted**. The names are different on some phones.
3. Some phone makers stop apps that you swipe away. [dontkillmyapp.com](https://dontkillmyapp.com/) explains where to change that for each maker.
4. Don't use **Force stop**. Raven then checks nothing until you open it again.

## Update

Download the new APK, check it and open it. It installs over the old one, and you stay signed in. The app does not tell you about new versions yet.

If Android says that the app was not installed, the new file was signed with another key. Don't remove your app to get around that. Check first that the file is from the Releases page.

## Remove it

1. In Raven, open **Settings**, then **Account**, and tap **Sign out**.
2. Remove the app like any other.
3. If you don't use Raven anywhere else, cancel the app password at your mail provider.

## Something is wrong

[Open an issue](https://github.com/kleenpulse/raven-mail/issues) and say which phone, which Android version and which version of Android System WebView you have. Everyone can read it, so leave out passwords, addresses and private mail.
