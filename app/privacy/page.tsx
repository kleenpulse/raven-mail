import type * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { RavenMark } from "@/components/shell/raven-mark";
import { PRIVACY_FACTS as FACT, PRIVACY_UPDATED } from "@/lib/privacy";
import { OPEN_GRAPH, SOURCE_URL } from "@/lib/site";

const TITLE = "Privacy";
const DESCRIPTION = "What Raven does with your mail password and your mail: what is kept, where, for how long, and which other companies get to see any of it.";

export const metadata: Metadata = {
	title: TITLE,
	description: DESCRIPTION,
	alternates: { canonical: "/privacy" },
	openGraph: { ...OPEN_GRAPH, url: "/privacy", title: "raven::privacy", description: DESCRIPTION },
};

const SECURITY_REPORT = "https://github.com/kleenpulse/raven-mail/security/advisories/new";

const updated = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(PRIVACY_UPDATED));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<section className="mt-12">
			<h2 className="font-display text-[24px] leading-tight tracking-[-0.02em] text-balance text-foreground">{title}</h2>
			<div className="mt-4 space-y-4">{children}</div>
		</section>
	);
}

function Points({ children }: { children: React.ReactNode }) {
	return <ul className="list-disc space-y-2.5 pl-5 marker:text-signal">{children}</ul>;
}

function Outside({ href, children }: { href: string; children: React.ReactNode }) {
	return (
		<a href={href} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4 hover:text-signal-ink dark:hover:text-signal">
			{children}
		</a>
	);
}

const OTHERS: { name: string; when: string; what: React.ReactNode }[] = [
	{
		name: "Your mail provider",
		when: "Always. That is where your mail is.",
		what: "Your sign-in, and everything you read, send, move or delete.",
	},
	{
		name: "TypeSafe (Jev) or SubQ, for answers",
		when: "Only if there is a key for one of them: a key you added in Settings, or one that the person who runs this server set. Without a key, Raven’s own engine (Kage) does this work on the server, and nothing goes to another company.",
		what: (
			<>
				When you ask a question: the question, the names and addresses of up to {FACT.askContacts} of your contacts, and for many questions the sender, the subject, how old it is and the first words of up to {FACT.askMessages} mails. When you press Deep triage: the sender’s address, subject and first words of mail from the last 48 hours. When you make a mail rule: the words of your rule, and the same three things for each new mail in your Inbox while Raven is open. That happens without asking you again, until you turn the rule off. If you test your rules or run them by hand, it is also done for your newest {FACT.ruleTestMessages} mails.
			</>
		),
	},
	{
		name: "SubQ, for writing help",
		when: "Only with your own SubQ key, and only when you press Summarize, Draft or Note.",
		what: `For a summary or a draft: your name and address, up to ${FACT.threadMessages} mails of that conversation with names, addresses and text, and what you typed about the reply. For the note: your name, and the sender, subject, age and first words of the mails in your daily brief, with the reasons they are in it.`,
	},
	{
		name: "Slack, Discord or your own webhook",
		when: "Only after you connect one and press Share, Send brief or Send test.",
		what: `The sender, subject, date and up to ${FACT.sharedPreviewLetters} letters of the mail you share, a link back to it, and a note if you write one. Your own webhook also gets the ID of the mail. For a brief: the sender, the subject, the reason and a link for each mail in it.`,
	},
	{
		name: "Open-Meteo, for the weather",
		when: "When the Overview shows the weather.",
		what: "A place, rounded to about 1 km, or the city name you type. It comes from your browser if you allow that. On a server at Vercel it is a guess from your IP address, unless you shared a place or picked a city. The server asks Open-Meteo, not your device, so Open-Meteo does not see your IP address. You can turn the weather off in Settings.",
	},
	{
		name: "The sender of a mail",
		when: "Only when you press Load images, turned on “Load Images Automatically” in Settings, or use Unsubscribe.",
		what: "Pictures come straight from the sender’s server, which then sees your IP address and that you opened the mail. For Unsubscribe, this server sends a short request to the address the sender put in the mail.",
	},
	{
		name: "The company that hosts this server",
		when: "Always.",
		what: "Every request passes through it, with your IP address. The public copy at raven-mail.vercel.app runs at Vercel and keeps its database at Neon.",
	},
];

export default function PrivacyPage() {
	return (
		<div className="relative flex-1">
			<header className="mx-auto flex max-w-[46rem] items-center justify-between gap-4 px-5 pt-6 sm:pt-10">
				<Link href="/" className="flex items-center gap-3 rounded-pill outline-none focus-visible:ring-2 focus-visible:ring-ring">
					<RavenMark className="size-9 [&_svg]:size-[18px]" />
					<span className="font-display text-[17px] tracking-[-0.01em] text-foreground">raven</span>
				</Link>
				<Link
					href="/overview"
					className="inline-flex h-10 items-center rounded-pill px-5 text-sm text-foreground ring-1 ring-border outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring dark:ring-glass-border"
				>
					Open Raven
				</Link>
			</header>

			<main className="mx-auto max-w-[46rem] px-5 pt-12 pb-24 text-[15px] leading-relaxed text-pretty text-ink-2 sm:pt-16">
				<p className="readout">Updated {updated}</p>
				<h1 className="mt-4 font-display text-[clamp(2.25rem,6vw,3.25rem)] leading-[1.04] tracking-[-0.03em] text-balance text-foreground">
					What Raven does with your mail
				</h1>
				<p className="mt-6">
					Raven is open source, so anyone can run a copy. This page describes what the code does. The person who runs this server can change the code and can see what passes through it, so use a server from someone you trust, or run your own.
				</p>

				<Section title="The short version">
					<Points>
						<li>Your mail password is never saved in a database. It is sealed and kept in a cookie on your own device.</li>
						<li>
							<strong className="font-medium text-foreground">Your password still passes through this server.</strong> The server opens the cookie each time it signs in to your mail provider for you.
						</li>
						<li>Your mail stays with your mail provider. This server reads it when you need it. It does not save your mails to a database. It saves only a few details, for features such as rules and reminders. They are listed below.</li>
						<li>Raven has no ads, no analytics and no trackers.</li>
						<li>Another company gets words from your mail only for the features listed below.</li>
					</Points>
				</Section>

				<Section title="Your password">
					<p>
						When you sign in, the server checks your address and password with your mail provider. Then it encrypts them (AES-256-GCM) with a secret that only the server has, and sends the result back as a cookie. Scripts in the page cannot read that cookie, and your device cannot open it.
					</p>
					<p>
						Each time Raven needs your mail, your device sends the cookie, and the server opens it for that request. The cookie ends {FACT.cookieDays} days after you last used Raven. Each mailbox has its own cookie, and you can have up to {FACT.mailboxes}.
					</p>
					<p>
						If you add a Jev or SubQ key in Settings, it is kept in the same cookie. The server also remembers that key in its memory while it runs.
					</p>
					<p>Use an app password if your provider has them. You can cancel an app password at any time, and then the cookie no longer works.</p>
				</Section>

				<Section title="Your mail on this server">
					<p>To be fast, the server keeps some of your mail in its memory for a while. It is not written to a disk or a database, and it is gone when the server restarts.</p>
					<Points>
						<li>Names, addresses, subjects and dates of mail from the last 30 days, with the first words of the newest ones. Raven uses this for {FACT.overviewSeconds} seconds, then reads it again.</li>
						<li>Files from mails you opened, and from mails that Raven loaded early because you could see them in a list. Raven uses them for {FACT.attachmentMinutes} minutes. You can turn “Load Messages Early” off in Settings.</li>
						<li>What the cards on your Overview show: packages with tracking and order numbers, flights with booking codes, and bills with amounts and dates. Raven reads the text of those mails for it.</li>
						<li>The first words of mails in your lists, the names of your folders, the results of Deep triage, and the city names you typed for the weather.</li>
						<li>What Raven’s own engine (Kage) compared: the words of your rules, and for a question you asked the names and addresses of your contacts, and the sender, subject and first words of mails.</li>
					</Points>
					<p>Old data can stay in memory after that time, until newer data takes its place. On this page, “first words” means up to {FACT.previewLetters} letters from the start of a mail.</p>
					<p>
						The server writes errors to a log. When a sign-in fails, the log keeps the answer from your mail provider, which can contain your address.
					</p>
				</Section>

				<Section title="Your mail on your device">
					<Points>
						<li>
							Your browser or app keeps a copy of your overview, your folder names and the first page of each folder you opened, for up to {FACT.savedMailDays} days. That is how Raven opens fast. The text of your mails is not in it, only the first words. You can turn it off in Settings under “Save Mail on This Device”, or empty it with “Clear Saved Mail”.
						</li>
						<li>Drafts you have not finished are kept on your device too.</li>
						<li>The questions you asked and the answers, with senders and subjects, stay in the tab until you close it or sign out.</li>
						<li>When you hide a card on the Overview, its tracking or order number, flight number or bill amount is kept, so that the card stays hidden.</li>
						<li>Signing out of all mailboxes removes all of this from the device, with your sign-in and your place for the weather. A mail that is still waiting to be sent at that moment can stay. Your settings stay, with your signature in them, and small things such as your streak. To remove those too, clear the site’s data in your browser.</li>
					</Points>
				</Section>

				<Section title="What the database holds">
					<p>A server can have a database. Raven works without one, but these features need it:</p>
					<Points>
						<li>Mail rules, blocked senders and reminders. The words, addresses and subjects in them are encrypted.</li>
						<li>Connections to Slack, Discord or a webhook. The full links are encrypted. The name you give a connection, the first part of its link and, for Discord, the names and numbers that Discord gives it are not.</li>
						<li>A list of what you did with those connections, with checks and mailbox exports, and with the subject of each mail you shared. It is not encrypted. The newest {FACT.activityRows} lines are kept.</li>
						<li>What your rules did with each mail, with sender and subject, encrypted. The newest {FACT.ruleRows.toLocaleString("en-GB")} actions are kept, and a longer list of mails that no rule matched.</li>
						<li>How you arranged your Overview, and whether you finished the welcome tour.</li>
					</Points>
					<p>
						Your address is not stored next to any of this. Each line has a code made from your address and your mail server. Nobody can make that code again without this server’s secret. There is one exception. Up to version 0.24.2, a mailbox check in Integrations wrote your address into the list above. Those lines stay until {FACT.activityRows} newer ones push them out.
					</p>
					<p>
						This stays when you sign out, so it is there when you come back. You can delete rules, blocked senders, reminders and connections one by one. A rule takes its history with it.
					</p>
					<p>
						To delete all of it for a mailbox, open Settings, then Account, and choose “Delete Saved Data”. Raven shows you the list first, then deletes it and signs you out of that mailbox on this device. In the desktop app, mail you scheduled is deleted too and will not be sent, except a message that is being sent at that moment. Your mail stays at your mail provider.
					</p>
					<p>
						On a server, two things can remain. Backups of the database can keep an old copy for a while. And another device that still uses that mailbox in Raven keeps its own copy of your Overview arrangement and your place in the tour, and can save them here again.
					</p>
					<p>
						In the desktop app, Raven keeps up to {FACT.desktopCopies} older copies of the database on your computer, in the folder “db.backups”. They stay until newer copies replace them. You can delete that folder yourself. It is in %APPDATA%\Raven on Windows, in ~/Library/Application Support/Raven on a Mac, and in ~/.config/Raven on Linux. If the database ever fails to open, Raven offers to go back to the newest copy. What is in that copy then comes back, scheduled mail too. A database that failed to open stays in the same place, with a name that starts with “db.broken”.
					</p>
				</Section>

				<Section title="Who else gets something">
					<dl className="divide-y divide-border dark:divide-glass-border">
						{OTHERS.map(({ name, when, what }) => (
							<div key={name} className="py-5 first:pt-0">
								<dt className="font-medium text-foreground">{name}</dt>
								<dd className="mt-1.5">{when}</dd>
								<dd className="mt-1.5">{what}</dd>
							</div>
						))}
					</dl>
					<p>These companies have their own privacy terms. Raven does not control what they do with what they get.</p>
				</Section>

				<Section title="The Android app">
					<p>
						The Android app is still being tested. It shows the pages of the Raven server you choose, so everything above is true for it as well: on a server run by someone else, your mail password passes through that server.
					</p>
					<Points>
						<li>Your sealed sign-in is kept on the phone. It is left out of Android’s backup and of moves to a new phone.</li>
						<li>
							While notifications are on, the phone asks the server for new mail about every {FACT.phoneMinutes} minutes while Raven is closed. It sends the same sealed cookie, and the server signs in to your mail provider to look. These checks also keep you signed in. You can turn notifications off in Settings.
						</li>
						<li>The notification shows the sender and the subject. Android keeps it until you dismiss it or read the mail in Raven. “Hide on Lock Screen” in Settings keeps it off a locked phone.</li>
						<li>If you change the server in Settings, your sign-in, saved mail and drafts from the old server stay on the phone. Sign out there first to remove them. They are not sent to the new server, unless both have the same host name. Your settings start fresh on the new server, “Hide on Lock Screen” too.</li>
						<li>The app uses no Google push service and has no ads or analytics.</li>
						<li>A file you open in another app is copied inside Raven first. Copies older than {FACT.phoneCopyHours} hours are deleted when Raven starts.</li>
					</Points>
				</Section>

				<Section title="The desktop app">
					<p>
						The desktop app runs the server on your own computer. Your password and your mail go straight from your computer to your mail provider, and the database is a folder on your disk. Mail you schedule for later waits there until it goes out. The other companies on this page can still get what is described above, when you use those features.
					</p>
					<p>
						The app also asks GitHub for new versions by itself, soon after it starts and every {FACT.updateHours} hours. On Windows, and with the AppImage on Linux, it downloads them too. GitHub then sees your IP address.
					</p>
				</Section>

				<Section title="Questions">
					<p>
						About this server, ask the person who runs it. About Raven itself, use <Outside href={SOURCE_URL}>the project’s page</Outside>, where you can also read all of the code. Everyone can read what you post there, so leave out passwords, addresses and private mail.
					</p>
					<p>
						If you found a security problem, <Outside href={SECURITY_REPORT}>report it in private</Outside>.
					</p>
				</Section>
			</main>
		</div>
	);
}
