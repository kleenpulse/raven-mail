# Raven for Android

This folder holds the Android app. It is a small Capacitor shell around the same web app the browser opens. The app has no copy of the web app inside it: it loads a Raven server over HTTPS, and adds the things a browser tab cannot do on a phone. The app uses the version from the repo root `package.json`.

Why it is built this way is written down in [ADR 0037](../docs/adr/0037-the-android-app-is-a-thin-shell-that-asks-the-server-for-new-mail.md).

## Versions

| Part | Version |
| --- | --- |
| Capacitor (`@capacitor/android`, `@capacitor/core`, `@capacitor/cli`) | 9.2.0 |
| Android Gradle Plugin | 9.4.1 |
| Gradle (through the wrapper) | 9.8.2 |
| Java | 21 |
| Kotlin | the one bundled with the Android Gradle Plugin |
| `minSdk` | 26 (Android 8.0) |
| `compileSdk` | 37 |
| `targetSdk` | 36, so a Raven server on the home network needs no extra permission (see the ADR) |
| WorkManager (`androidx.work:work-runtime`) | 2.12.0 |
| Robolectric, for the unit tests | 4.18.1 |
| Node, for the Capacitor CLI only | 24 or newer |
| Oldest Android System WebView the app accepts | 111 |

The AndroidX versions are in `native/variables.gradle`.

## Scripts (run from the repo root)

| Command | What it does |
| --- | --- |
| `bun run android:setup` | Installs this folder's packages. No install scripts run. |
| `bun run android:sync` | Runs `cap sync android`. It writes the generated config files that Git ignores into `native/`. Run it once before the first Gradle build, and again after a Capacitor upgrade. |

To build on your own machine you need JDK 21 and the Android SDK (platform 37 and its build tools). Then, from `android/native`:

```sh
./gradlew testDebugUnitTest assembleDebug
```

The debug app lands in `native/app/build/outputs/apk/debug/`. A debug app has its own signing key, so it cannot update an app that came from CI. Apps for users come only from CI (`.github/workflows/android.yml`).

## Tests

The unit tests are in `native/app/src/test/` and need no phone. `LinksTest` and `WireTest` check plain rules. The others run the real app code on Robolectric, a copy of Android 17 that runs in Java:

- `ShellTest` starts the app and checks the first run, a dead or slow or broken server, an old WebView, tapped notices, `mailto:` links, a change of server, downloads and the screen edges. It also proves that the page can call no plugin but `RavenShell`.
- `MailCheckTest` runs the background check against a small fake Raven server.
- `FilesTest` sends a file in parts, then saves it or opens it.
- `SharedTest` shares photos and files into the app, and checks the limits and the addresses it refuses.

The first run downloads Robolectric's copy of Android, about 200 MB. These tests use a stand-in for the WebView, so no real web page runs in them. Try each change to the shell on a real phone too. On Windows one test is skipped, because Android's `FileProvider` does not understand Windows paths. It runs in CI.

## How it fits together

All the Kotlin is in `native/app/src/main/java/io/github/kleenpulse/raven/`.

- `MainActivity.kt` builds the Capacitor config when the app starts, from the saved server address. `capacitor.config.json` only names the app and the folders. The activity also owns the cover screens, Back, downloads and the links that open Raven. Before the first choice of a server it loads nothing.
- `Cover.kt` is the screen that sits over the web page: loading, first run, "can't reach the server" with Retry, and "update Android System WebView". So the user never sees a blank page or a browser error page.
- `RavenShellPlugin.kt` is the only plugin the page can call. Its calls are `info`, `askNotices`, `showNotice`, `read`, `watch`, `seen`, `openOutside`, `file`, `shared`, `theme` and `changeServer`, and it sends one event, `open`. The page's side of it is `lib/android/bridge.ts`. Calls to any other Capacitor plugin are dropped.
- `Links.kt` decides where a link goes. A link on the Raven server stays in the app. `mailto:` opens compose. Other web links open in the phone's browser. Everything else is blocked. A link inside a mail takes another way: a WebView does not let the mail's frame open anything, so the page sends the address through `openOutside`. The file also turns `raven://open/...` into a page path, and `mailto:` links and shared text into a compose link.
- `Files.kt` takes a file from the page in parts. It saves it in Downloads, or opens it in another app from a copy in the cache.
- `Shared.kt` goes the other way. It holds the addresses of the files another app shares into Raven, and gives the page one file at a time, in parts, by its id. It takes up to 20 files of 64 MB each, and refuses Raven's own files.
- `MailCheck.kt` is the background check. WorkManager runs it about every 15 minutes while the network is up. For each mailbox with notifications on, it asks the server `GET /api/mail/arrivals` with that mailbox's cookie, and shows the notice the server sends back. It skips the check while the app is on screen, because the page does it then.
- `Notices.kt` owns the one notification channel, "New mail".
- `Wire.kt` checks every value that crosses between the page, the server and Kotlin. `Store.kt` keeps the server address, which mailboxes to watch and the last mail seen for each.
- `www/index.html` is a placeholder. Capacitor wants a web folder, and Raven's pages come from the server.

## What the phone stores

- The sign-in cookies, in the WebView's cookie store. Each one holds a mail password sealed by the server. The phone cannot open it.
- The server address, the list of mailboxes to watch (account keys, never an address), the last mail seen for each, and whether notices stay off the lock screen.
- Files the user saved, and a copy of each file opened in another app. The copies are deleted after a day. A file shared into Raven is not copied.

Android backup and device-to-device transfer are off for the app (`allowBackup="false"` and `res/xml/data_extraction_rules.xml`), so the cookies do not leave the phone that way.

## Signing a release

CI signs the release app and bundle when these repository secrets exist. Without them it uploads the debug app only. Every run also builds an unsigned release app, to check that code shrinking works, and does not upload it.

| Secret | What it holds |
| --- | --- |
| `RAVEN_ANDROID_KEYSTORE_BASE64` | The keystore file, base64 encoded |
| `RAVEN_ANDROID_KEYSTORE_PASSWORD` | The keystore password |
| `RAVEN_ANDROID_KEY_ALIAS` | The name of the key in the keystore |
| `RAVEN_ANDROID_KEY_PASSWORD` | The key password |

Pull requests never get the secrets. Keep a copy of the keystore somewhere safe: an app signed with a new key cannot update one signed with the old key.

CI uploads the files as the `raven-android` artifact: `Raven-<version>-debug.apk`, and when signed `Raven-<version>.apk` and `Raven-<version>.aab`, with `SHA256SUMS.txt`.

## Trying a server on your own network

Release builds accept an HTTPS server only. A debug build also accepts `http://`, so it can load `next dev` from a computer on the same Wi-Fi. On the first-run screen choose "Use my own server" and enter the address, or long-press the app's icon later and choose "Change server".
