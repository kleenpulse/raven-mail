# raven: mail, briefed

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![CI](https://github.com/kleenpulse/raven-mail/actions/workflows/ci.yml/badge.svg)](https://github.com/kleenpulse/raven-mail/actions)
[![Sponsors](https://img.shields.io/github/sponsors/kleenpulse)](https://github.com/sponsors/kleenpulse)

A self-hosted mail client for Gmail, Outlook, Yahoo, iCloud, Fastmail, Proton (Bridge), and any IMAP/SMTP mailbox — with an **Overview** that answers "what needs me?" and **Ask Jev**, an assistant that finds things in your inbox without making anything up.

![Raven Overview in the Nebula theme](.github/assets/overview-nebula.png)

## Why Raven

- **No password database.** Your mail credentials live only in an encrypted cookie in your browser. Raven never stores them on a server. The server does open that cookie each time it reads your mail, so use a server you trust, or run your own.
- **Jev can't make things up.** Jev is a decision model, not a text generator. It picks from fixed options and every answer cites the emails it came from. See [Jev, honestly](#jev-honestly).
- **Trackers are blocked.** Remote images stay blocked until you click, and emails render in a sandboxed iframe with no scripts.

## What's inside

- **Overview** (`/overview`, the home screen) — replies you owe and who owes you (judged against each person's usual reply time), reply debt with a payoff plan, inbox "weather", received vs sent, mail mix, arrival heatmap turned into suggested check-in times, newsletter open rates (A–F) with unsubscribe links, storage, a daily brief, and a reply-zero streak.
- **Ask Jev** (⌘/Ctrl + K anywhere, then type your question) — questions like "who's waiting on my reply?", "receipts this month", "anything about the roadmap?". Answers show the emails they came from, how sure Jev is, and exactly what was searched.
- **Mail** (`/mail`) — the three-pane reader: folders, list with previews, and a sandboxed message view.
- **Integrations** (`/integrations`) — step-by-step health checks for your mail account and Jev; Slack, Discord and signed JSON webhooks (Zapier, Make, n8n) for **Share** from the reader and **Send brief** from the Overview; and a resumable **mailbox export** to `.mbox`. Every connect, test and delivery streams its progress and lands in an activity log.
- **Two skins** — *Ember* (light: warm paper, coral) and *Nebula* (dark: deep-teal glass, gold and cyan). The sun/moon button in the rail switches between them.

## Jev, honestly

[Jev](https://docs.typesafe.ai) is TypeSafe's *decision model*: it answers typed questions (pick one of these options, score this, yes/no) and returns probabilities — it does **not** write text. Raven uses it for exactly that:

1. **Understand** — one Jev call picks the intent, time range, and contact from fixed options.
2. **Search** — Raven filters your mail (dates and counts are computed in code, never by the model).
3. **Rank** — for topic searches, Jev picks which candidate emails best answer the question; the probabilities become the ranking.
4. **Answer** — a templated answer plus the cited emails. Low confidence shows "did you mean" chips instead of guessing.

Email text only ever reaches Jev as data to choose between, and Jev can't take actions, so a hostile email can at worst rank itself higher. Each user can bring their own TypeSafe key in **Settings → Account** (it is checked once, then kept only inside the encrypted session cookie, and wins over the server key). **Deep triage** (a button, never automatic) asks Jev to re-score your last 48 hours.

### Kage: the same questions, without a key

Not everyone has a Jev key, so Raven ships **Kage** (`lib/kage/`), a built-in engine that answers Jev's exact `systemOne` contract (`choice`, `score`, `noul`) with no network and no account. It scores each option with BM25 over word stems plus a small mail lexicon ("invoice" ≈ "receipt", "owes me" ≈ "no reply"), turns the scores into probabilities, and like Jev it never writes text: email content is only evidence, so it can't add options or change the question.

- With no key, Ask and Deep triage run on Kage, labelled **Kage** in the UI. If a Jev call fails (bad key, rate limit, outage), Kage answers it instead.
- `KAGE=off` turns it off; then keyless sessions use the keyword rules.
- `bun run eval:kage` (or **Kage** in the dev nav, `/dev/kage`) scores Kage against the keyword rules, and against Jev when `TYPESAFE_API_KEY` works, on labeled fixtures in `test/fixtures/kage/`. The **blind** split was written after tuning stopped. Read that one.

### SubQ: a second engine, and writing help with your own key

[SubQ](https://docs.subq.ai) speaks the same `systemOne` contract, so **SubQ Snap** is a second decision engine next to Jev. The order is: a key the user saved, then the server's key; for each, Jev before SubQ; a key the provider rejected is skipped; Kage catches failed calls. The UI names the engine that really answered ("Ask SubQ").

SubQ also has an LLM, **SubQ Savant**. With their **own** SubQ key (Settings → Account), a user gets three writing features. All of them stream, and none of them sends anything:

- **Summarize** in the reader: what the conversation is about, and a to-do list with deadlines.
- **Draft** in a reply: pick a tone, optionally say what the reply should say, then insert the draft into the editor and edit it.
- **Note** on the Overview's daily brief: the brief as a short paragraph.

The server's `SUBQ_API_KEY` is never used for writing. Raven uses Chat Completions (SubQ deletes inputs within 60 days and doesn't train on them), never the Responses API (which keeps every turn until deleted). Emails go to the model as data, and every prompt tells it not to follow instructions inside them.

An LLM "narrator" for Ask answers can be plugged in at `lib/jev/ask/narrate.ts`; none ships today.

## Stack

- **Next.js 16** (App Router) · React 19 · TypeScript · **bun**
- **shadcn/ui** on Base UI + Tailwind CSS v4 (tokens in `app/globals.css`)
- **TanStack Query** (reads via GET route handlers) · **nuqs** (URL state) · **Zustand** (compose, Ask history)
- **imapflow** + **mailparser** to read, **nodemailer** to send
- **@typesafe-ai/sdk** (Jev, and SubQ Snap through the same client), with Kage and then keyword heuristics as fallbacks; SubQ Savant over plain `fetch` streaming
- **Neon Postgres** + **Drizzle** (integrations only) — `@neondatabase/serverless` over HTTP; the desktop app uses **PGlite** instead
- **Electron** for the desktop app (`desktop/`)

## Quick start

```bash
bun install
cp .env.example .env.local
# set SESSION_SECRET (openssl rand -base64 32)
bun run dev
```

Integrations need a Postgres database (everything else runs without one). With Neon: paste `DATABASE_URL` and `DATABASE_URL_UNPOOLED` from the console (or run `bunx neon env pull`), then:

```bash
bun run db:migrate   # applies lib/db/migrations using the direct (unpooled) URL
```

Open http://localhost:3000 and sign in. In development, **Continue in dev mode** opens a seeded mailbox with 45 days of realistic traffic — no account needed.

### Going public

Set `APP_URL` to the deployment's public origin; canonical, Open Graph and sitemap URLs use it. Every deployment is `noindex` by default, because self-hosted copies all serve the same landing page and a personal `/login` shouldn't be searchable. Set `SEO_INDEX=true` only on the deployment that should show up in search. To verify it in Google Search Console, pick the "HTML tag" method and set `GOOGLE_SITE_VERIFICATION` to the tag's `content` value.

### Providers

| Provider | Notes                                                              |
| -------- | ------------------------------------------------------------------ |
| Gmail    | Enable IMAP, turn on 2-Step Verification, use an **App Password** |
| Outlook  | App password if 2FA is on                                          |
| Yahoo    | App password under Account Security                                |
| iCloud   | App-specific password from appleid.apple.com                       |
| Fastmail | Session / app password                                             |
| Proton   | Proton Bridge on localhost (`ALLOW_LOOPBACK_MAIL_HOSTS=true` in production) |
| Custom   | Your own IMAP/SMTP hosts, ports, TLS                               |

## Deploy

### Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fkleenpulse%2Fraven-mail&env=SESSION_SECRET&envDescription=32%2B%20random%20characters%20that%20encrypt%20the%20session%20cookie.%20Generate%20with%20openssl%20rand%20-base64%2032&envLink=https%3A%2F%2Fgithub.com%2Fkleenpulse%2Fraven-mail%2Fblob%2Fmain%2F.env.example)

The button asks for `SESSION_SECRET`. Generate one with `openssl rand -base64 32`.

### Docker

```bash
docker build -t raven .
docker run -d -p 3000:3000 --env-file .env raven
```

Or with Compose:

```bash
cp .env.example .env
# set SESSION_SECRET (openssl rand -base64 32)
docker compose up -d
```

The image runs Node 24 on port 3000 as a non-root user.

### Good to know

- **Integrations need Neon.** On the web they store data in Postgres through `@neondatabase/serverless`, which talks over HTTP. Use [Neon](https://neon.tech) (the free tier works), or Neon's local HTTP proxy in front of a plain Postgres. Everything else runs with no database. The desktop app doesn't need any of this: it has its own database built in.
- **Behind a reverse proxy, raise its upload limit.** Raven sends a message's files in one request of up to 26 MB. nginx stops requests at 1 MB by default, so set `client_max_body_size 26m;` or sends with files will fail.
- **Point people to your source.** `NEXT_PUBLIC_SOURCE_URL` sets the "Source code" link in Settings → About and the landing footer. If you run a modified copy for other people, AGPL-3.0 asks you to offer them your source, so point it at your fork.

## Desktop

Raven also runs as a desktop app on Windows, macOS and Linux. It's the same Raven, with its server running on your own computer.

| System | Download |
| --- | --- |
| Windows 10/11 (x64) | the `.exe` installer (installs for your user, no admin needed) |
| macOS 13+ (Apple Silicon or Intel) | the `.dmg` for your Mac (`arm64` or `x64`) |
| Linux (x64) | the `.deb`, or the `.AppImage` |

Installers come with each release on the [Releases](https://github.com/kleenpulse/raven-mail/releases) page, starting with the first release after the desktop app's update support. Between releases, the **Desktop** workflow in GitHub Actions builds them too: open a run and download your system's installer from **Artifacts**. Each download includes `SHA256SUMS.txt` so you can check the files.

**First launch.** The builds aren't code-signed yet, so your system warns you once:

- **Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** macOS says it can't verify Raven. Open **System Settings → Privacy & Security** and click **Open Anyway**. Or run `xattr -dr com.apple.quarantine /Applications/Raven.app` once.
- **Linux:** the `.deb` is the easy way. For the AppImage, run `chmod +x` on it first. On Ubuntu 24.04 and later it may also need an AppArmor allowance.

**What's different on desktop**

- Integrations, rules, blocked senders and reminders use a database built into the app. There's nothing to set up.
- Proton Bridge works. It runs on your own computer, and the desktop app allows that.
- Jev works with your own key (Settings → Account). Without one, Kage answers.
- The weather under the date can't use your location. Click "Choose your city for the weather" and type your city instead.
- Raven checks for new versions by itself. On Windows and with the AppImage, it downloads the update and asks you to restart. On a Mac and with the `.deb`, it opens the download page, and you install the new version over the old one. You can also pick **Check for updates…** in the File menu (the Raven menu on a Mac) or the tray menu.

**Where your data lives**

| Windows | macOS | Linux |
| --- | --- | --- |
| `%APPDATA%\Raven` | `~/Library/Application Support/Raven` | `~/.config/Raven` |

That folder holds the database, the logs and the keys that lock your session. Before Raven updates the database, it saves a copy in `db.backups` next to it and keeps the last three. If the database ever won't open, Raven offers to go back to the newest copy. The keys are kept in your system's keychain. On Linux without GNOME Keyring or KWallet they're saved unencrypted, and only your user can read them, so install a keyring if you can.

**Working on the desktop app**

```bash
bun run desktop:setup     # once: installs desktop/ packages and Electron
bun run desktop:dev       # Electron on next dev (stop your own next dev first)
bun run desktop:preview   # Electron on a production build, no installer
```

[`desktop/README.md`](desktop/README.md) explains how it works and why. Installers for other people are only built by CI. [`desktop/RELEASING.md`](desktop/RELEASING.md) covers releases, updates and code signing.

## Android

Raven for Android is still being tested. There is no release yet. It is a small app that shows a Raven server: the public one, or your own. It tells you about new mail while it is closed (it checks about every 15 minutes), opens mail links, and takes photos and files from other apps.

It is not like the desktop app. The server does not run on your phone, so **your mail password passes through the server you choose**.

- [Install guide](android/INSTALL.md), for the first release
- [How it is built](android/README.md), and [why it is built that way](docs/adr/0037-the-android-app-is-a-thin-shell-that-asks-the-server-for-new-mail.md)

## Privacy & security model

The same things in plain words, for the people who use your server, are on Raven's own `/privacy` page (`app/privacy/page.tsx`).

- **Mail credentials never touch the database.** They live only in an AES-256-GCM encrypted, `httpOnly` cookie; `SESSION_SECRET` is mandatory in production.
- **On a server that someone else runs, your mail password passes through that server.** It opens the cookie for each request to sign in to your mail provider, so the person who runs it could read the password. This is also true for the Android app.
- **Words from your mail go to Jev or SubQ only when there is a key for them**, yours or the server's. Ask and Deep triage send them when you use them. A mail rule sends the sender, subject and preview of each new Inbox mail by itself while Raven is open. Without a key, Kage answers on the server and nothing is sent.
- **The database holds integrations, mail rules, blocked senders and follow-up reminders.** A rule's wording, a blocked address and a reminder's subject and recipient are sealed with AES-256-GCM per row, like integration secrets, so no address is stored in the clear. Rotating the secret they're keyed by makes them unreadable, as it does integrations.
- **Integrations**: webhook URLs and signing secrets **sealed with AES-256-GCM** (bound to their row, keyed by `INTEGRATIONS_SECRET` or `SESSION_SECRET`), plus an activity log (the newest 500 events per mailbox) whose summaries include the subject of emails you chose to share. Rows are keyed by an HMAC of the mailbox identity — no email addresses are stored.
- **Integrations send nothing unless you ask.** Share, Send brief and tests are explicit clicks. Shares carry subject, sender, date and a 280-character preview; never full bodies or attachments. Discord deliveries can't ping anyone; Slack text is escaped.
- Outbound webhooks can't reach private networks (checked when the socket connects, so DNS rebinding doesn't help), don't follow redirects, and time out after 8s. Generic webhooks are signed per [Standard Webhooks](https://www.standardwebhooks.com).
- Analytics come from a **live 30-day window** of message headers (one IMAP connection, cached ~90s in memory). Nothing is written to disk.
- Email bodies render in a **sandboxed iframe** (no scripts) with a strict CSP; **remote images are blocked** until you click "Load images".
- TLS is enforced for preset providers; STARTTLS is required on non-TLS ports; production blocks custom hosts on private networks.
- API routes check the session, validate input with Zod, and reject cross-origin writes. Ask Jev and Deep triage are rate-limited.
- Ask history lives in `sessionStorage` (gone when the tab closes); the streak and brief dismissals live in `localStorage` on your device.

## Keyboard

| Key          | Action                   |
| ------------ | ------------------------ |
| `⌘/Ctrl + K` | Search, jump or ask Jev  |
| `C`          | Compose                  |
| `J` / `K`    | Next / previous message  |
| `U`          | Back to list             |
| `/`          | Search the folder        |
| `Esc`        | Close / clear            |

## Scripts

```bash
bun run dev        # next dev
bun run build      # production build
bun run lint       # eslint
bun run typecheck  # tsc --noEmit
bun test           # unit tests (metrics, planner, MIME, reply, auth, integrations, mbox)
bun run check:payload   # fail if known malware markers are in the tree
bun run db:generate  # new migration from lib/db/schema.ts
bun run db:migrate   # apply migrations (direct connection)
bun run db:studio    # browse the integrations tables
bun run bump patch   # cut a release (patch|minor|major|x.y.z) — see Releases
bun run desktop:dev  # desktop app on next dev (see Desktop)
```

## Releases

`CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and ships inside the app: the What's New card after an upgrade, the changelog
dialog (account menu, Settings → About, or any URL + `#changelog`) all read it.
Add plain-English, user-facing entries under `[Unreleased]` as you work.

`bun run bump patch|minor|major|x.y.z` moves `[Unreleased]` under a dated
heading, syncs `package.json`, commits `chore(release): vX.Y.Z` and tags it. It
refuses a dirty tree or an empty `[Unreleased]` (`--allow-empty` overrides) and
never pushes. The What's New card shows once per device per version; a fresh
browser records the version silently instead.

## Architecture

```
app/
  (app)/overview     dashboard (home)
  (app)/mail         three-pane mail
  (app)/integrations health checks, chat/webhook connections, mailbox export
  api/mail/*         GET reads (folders, messages, message)
  api/overview       dashboard data (?days=30&tz=…)
  api/jev/ask        Ask Jev — streams NDJSON stage events + answer
  api/jev/triage     on-demand Deep triage
  api/integrations/* overview, activity, connect + check (NDJSON steps), share, brief, export plan/chunk
lib/
  mail/              imap, smtp, snapshot, previews, MIME, sanitize, dev store
  insights/          pure metrics: obligations, reply times, rhythm, newsletters, weather
  jev/ask/           planner, retrieval, ranking, answers (pure where possible)
  integrations/      providers (Slack, Discord, webhook), delivery + retries, SSRF-safe fetch, sealing, diagnostics, mbox export
  db/                Drizzle schema + migrations (Neon on the web, PGlite in the desktop app)
  actions/           server actions (mutations only)
  server/            route guard, TTL cache, rate limiter, connection semaphore
components/
  overview/          bento widgets (+ orbit/ constellation)
  jev/               Ask tray, answers, hero prompt
  integrations/      board, detail sheet, step progress, activity, export panel, share menus
  shell/             nav rail, frame, theme switch
  settings/          /settings registry, rows, board
  whats-new/         What's New card + #changelog dialog (CHANGELOG.md via lib/changelog)
  mail/              list, reader, compose, sandboxed email frame
  viz/               hand-drawn SVG charts (sparkline, ring, circles, bars, heat dots)
```

## Contributing

Bug reports, provider quirks and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Found a security bug? Report it privately, as described in [SECURITY.md](SECURITY.md).

## Sponsor

Raven is free. If it saves you time, [GitHub Sponsors](https://github.com/sponsors/kleenpulse) keeps it going.

## License

Raven is licensed under [AGPL-3.0-or-later](LICENSE). `components/motion-garden/` is MIT; see [its LICENSE](components/motion-garden/LICENSE).

In plain words: you can use Raven, change it and self-host it. If you run a modified version for other people over a network, you must share your changes with them.
