import type { PrefKey } from "@/lib/prefs/schema";

export const SECTION_IDS = ["appearance", "mail", "rules", "notifications", "sync", "keyboard", "tour", "account", "about"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const SECTIONS: Record<SectionId, { label: string; blurb: string; group: "Preferences" | "You" }> = {
	appearance: { label: "Appearance", blurb: "Change the theme, the size and the animations.", group: "Preferences" },
	mail: { label: "Mail", blurb: "How you read, send and delete mail.", group: "Preferences" },
	rules: { label: "Rules", blurb: "Sort new mail with rules written in plain words.", group: "Preferences" },
	notifications: { label: "Notifications", blurb: "How Raven tells you about new mail.", group: "Preferences" },
	sync: { label: "Sync & Storage", blurb: "How often Raven checks for mail, and what it saves on this device.", group: "Preferences" },
	keyboard: { label: "Keyboard", blurb: "Use keys instead of the mouse.", group: "Preferences" },
	tour: { label: "Tour & Voice", blurb: "The welcome tour and the voice that reads it.", group: "Preferences" },
	account: { label: "Account", blurb: "The mailbox you're signed in to.", group: "You" },
	about: { label: "About", blurb: "The app version, what changed, and a way to start over.", group: "You" },
};

export type SettingEntry = {
	id: string;
	section: SectionId;
	/** Card title the row sits under. */
	card: string;
	label: string;
	description?: string;
	keywords?: string;
	/** Prefs this row owns: drives the modified dot and per-row reset. */
	prefs?: PrefKey[];
	/** Control sits under the label instead of beside it. */
	stack?: boolean;
	/** Only the desktop app has this setting; the web hides the row. */
	desktopOnly?: boolean;
	androidBridge?: number;
};

const DESKTOP = Boolean(process.env.RAVEN_DESKTOP_BUILD);

/** Every row, in display order. Search and the section pages both read this. */
export const SETTINGS: SettingEntry[] = [
	{
		id: "theme",
		section: "appearance",
		card: "Colors",
		label: "Theme",
		description: "Ember is light and warm. Nebula is dark teal. System matches your device.",
		keywords: "dark light mode color scheme",
	},
	{
		id: "ui-size",
		section: "appearance",
		card: "Display",
		label: "Size",
		description: "Makes everything bigger: text, buttons and spacing.",
		keywords: "interface zoom scale font text bigger larger accessibility",
		prefs: ["appearance.uiSize"],
	},
	{
		id: "density",
		section: "appearance",
		card: "Display",
		label: "Message Spacing",
		description: "How much space each message gets in the list.",
		keywords: "density compact comfortable rows",
		prefs: ["appearance.density"],
	},
	{
		id: "motion",
		section: "appearance",
		card: "Accessibility",
		label: "Reduce Motion",
		description: "Turn off sliding and bouncing animations. System matches your device.",
		keywords: "animation accessibility vestibular",
		prefs: ["appearance.motion"],
	},
	{
		id: "transparency",
		section: "appearance",
		card: "Accessibility",
		label: "Reduce Transparency",
		description: "Use solid backgrounds instead of see-through glass in menus and panels.",
		keywords: "blur glass contrast accessibility",
		prefs: ["appearance.reduceTransparency"],
	},
	{
		id: "ask-pill",
		section: "appearance",
		card: "Ask Jev",
		label: "Show Ask Jev Button",
		description:
			"The button at the bottom of the page. It hides while you scroll down and comes back when you scroll up. The Ask button in the side bar still opens it when it's off.",
		keywords: "jev floating pill button hide show scroll assistant",
		prefs: ["appearance.askPill"],
	},
	{
		id: "local-weather",
		section: "appearance",
		card: "Overview",
		label: "Local Weather",
		description:
			"Show the weather where you are under the date. Raven uses your rough location, rounded to about 1 km, only to look up the weather. Turning this off also forgets a location you shared on this device.",
		keywords: "location gps place weather temperature forecast privacy geolocation",
		prefs: ["overview.localWeather"],
	},
	{
		id: "temperature-unit",
		section: "appearance",
		card: "Overview",
		label: "Temperature",
		description: "How the weather under the date shows the temperature.",
		keywords: "celsius fahrenheit degrees unit weather °c °f",
		prefs: ["overview.temperatureUnit"],
	},
	{
		id: "life-cards",
		section: "appearance",
		card: "Overview",
		label: "Packages, Flights and Bills",
		description:
			"Show a card at the top of the Overview for each package, flight and bill found in your Inbox. Raven reads them from the mail itself and looks nothing up outside the app. Turning this on again also brings back cards you hid.",
		keywords: "life cards package parcel delivery shipping flight trip travel bill invoice due payment",
		prefs: ["overview.lifeCards"],
	},
	{
		id: "remote-images",
		section: "mail",
		card: "Reading",
		label: "Load Images Automatically",
		description: "Show pictures from the sender's server without asking. Senders can sometimes tell when you open their mail.",
		keywords: "remote privacy tracking pixels",
		prefs: ["mail.remoteImages"],
	},
	{
		id: "force-dark",
		section: "mail",
		card: "Reading",
		label: "Dark Emails",
		description:
			"In the dark theme, make bright emails like newsletters dark too. Emails with their own dark look use it. Some logos can be hard to see, so each email has a Force dark button to switch back.",
		keywords: "force dark mode night newsletter bright white light invert theme",
		prefs: ["mail.forceDark"],
	},
	{
		id: "preload",
		section: "mail",
		card: "Reading",
		label: "Load Messages Early",
		description: "Download the messages you can see ahead of time, so they open right away.",
		keywords: "preload prefetch speed performance data bandwidth",
		prefs: ["mail.preload"],
	},
	{
		id: "threading",
		section: "mail",
		card: "Reading",
		label: "Conversations",
		description: "Group replies into one row, and show the whole conversation when you open a message.",
		keywords: "threads threading conversation group replies",
		prefs: ["mail.threading"],
	},
	{
		id: "links-panel",
		section: "mail",
		card: "Reading",
		label: "Links Panel",
		description: "Show a Links toggle under each message's date that opens a side panel where you can inspect or copy web links for another browser.",
		keywords: "links url copy browser extract panel side sidebar magic",
		prefs: ["mail.linksPanel"],
	},
	{
		id: "split-inbox",
		section: "mail",
		card: "Inbox tabs",
		label: "Inbox Tabs",
		description: "Sort the Inbox into tabs, so updates and newsletters wait apart from mail from people.",
		keywords: "split inbox tabs categories important updates newsletters receipts promotions social",
		prefs: ["mail.splitInbox"],
	},
	{
		id: "split-tabs",
		section: "mail",
		card: "Inbox tabs",
		label: "Which Tabs",
		description: "Important is always there. A kind of mail without its own tab goes to Important.",
		keywords: "split inbox tabs categories updates newsletters receipts promotions social",
		prefs: ["mail.splitTabs"],
	},
	{
		id: "undo",
		section: "mail",
		card: "Deleting",
		label: "Undo Time",
		description: "How long you have to undo an archive, move or delete.",
		keywords: "delete trash archive move grace timer",
		prefs: ["mail.undoMs"],
	},
	{
		id: "swipe-right",
		section: "mail",
		card: "Swiping",
		label: "Swipe Right",
		description: "On a touch screen, what happens when you swipe a message to the right.",
		keywords: "swipe gesture touch phone tablet archive trash delete read right",
		prefs: ["mail.swipeRight"],
	},
	{
		id: "swipe-left",
		section: "mail",
		card: "Swiping",
		label: "Swipe Left",
		description: "On a touch screen, what happens when you swipe a message to the left.",
		keywords: "swipe gesture touch phone tablet archive trash delete read left",
		prefs: ["mail.swipeLeft"],
	},
	{
		id: "undo-send",
		section: "mail",
		card: "Sending",
		label: "Undo Send",
		description: "How long you have to take back a message after you press Send.",
		keywords: "undo send unsend cancel recall delay wait",
		prefs: ["mail.undoSend"],
	},
	{
		id: "signature",
		section: "mail",
		card: "Sending",
		label: "Signature",
		description: "Added under new messages, and above the quote when you reply or forward. Saved on this device only.",
		keywords: "signature sign off footer name title",
		prefs: ["mail.signature"],
	},
	{
		id: "mail-layout",
		section: "mail",
		card: "Layout",
		label: "Mail Layout",
		description: "Set the message list back to its normal width.",
		keywords: "reset split pane reading pane width wide reader",
	},
	{
		id: "email-links",
		section: "mail",
		card: "Email links",
		label: "Use Raven for Email Links",
		description: "When you click an email link in another app or on a website, Raven opens a new message with it.",
		keywords: "mailto default email app client handler links protocol",
		desktopOnly: true,
	},
	{
		id: "blocked",
		section: "mail",
		card: "Blocked senders",
		label: "Blocked Senders",
		description:
			"Their mail is hidden from your Inbox list, not deleted, so unread counts still include it. Saved to your account, so it works on every device.",
		keywords: "block blocked unblock spam sender domain screener",
		stack: true,
	},
	{
		id: "rules-list",
		section: "rules",
		card: "Your rules",
		label: "Rules",
		description:
			"Each rule is a few words about the mail it's for, and one thing to do with it. The first rule that fits an email acts on it. Saved to your account.",
		keywords: "rules filters automation sort archive move trash star read run",
		stack: true,
	},
	{
		id: "rules-new",
		section: "rules",
		card: "New rule",
		label: "Add a Rule",
		description: "Say which mail it's for and what to do, then preview it on your last 50 messages before you save.",
		keywords: "create rule filter preview dry run",
		stack: true,
	},
	{
		id: "rules-activity",
		section: "rules",
		card: "Recent activity",
		label: "Recent Activity",
		description: "What your rules did lately, and how sure they were. Moves can be undone here.",
		keywords: "rules log history undo activity",
		stack: true,
	},
	{
		id: "notify-kinds",
		section: "notifications",
		card: "New mail",
		label: "Tell Me About",
		description: "Pick which kinds of new mail get the pop-up and the notification from your computer. They're the same kinds as the Inbox tabs. Turning a tab off doesn't change this.",
		keywords: "filter which mail kinds categories important updates newsletters receipts promotions social mute quiet",
		prefs: ["notify.kinds"],
	},
	{
		id: "banner-position",
		section: "notifications",
		card: "New mail",
		label: "Pop-up Position",
		description: "Pick the corner for the new mail pop-up. It shows when unread mail reaches your Inbox, on any page, and hides after 8 seconds.",
		keywords: "banner toast popup alert corner arrival",
		prefs: ["notify.bannerPosition"],
	},
	{
		id: "system-notifications",
		section: "notifications",
		card: "New mail",
		label: "Desktop Notifications",
		description: DESKTOP
			? "Show a notification from your computer when new mail reaches your Inbox and Raven isn't the window you're using. Click it to open the message."
			: "Show a notification from your computer when new mail reaches your Inbox and you're in another tab or app. Click it to open the message. Raven has to stay open in a tab.",
		keywords: "system notification alert toast windows mac linux action center browser permission allow background tab",
		prefs: ["notify.system"],
	},
	{
		id: "hide-on-lock",
		section: "notifications",
		card: "New mail",
		label: "Hide on Lock Screen",
		description: "New mail does not show while your phone is locked. The notification is there when you unlock it. This needs a PIN, a pattern or a password on your phone.",
		keywords: "private secret sender subject locked phone",
		prefs: ["notify.hideOnLock"],
		androidBridge: 2,
	},
	{
		id: "focus-refetch",
		section: "sync",
		card: "Checking for mail",
		label: "Check When You Return",
		description: "Check for new mail when you switch back to this tab.",
		keywords: "focus refresh sync window tab reload",
		prefs: ["sync.focusRefetch"],
	},
	{
		id: "freshness",
		section: "sync",
		card: "Checking for mail",
		label: "How Often to Check",
		description: "Live checks most often. Saver checks less, to save data and battery.",
		keywords: "freshness frequency sync interval polling network battery data stale",
		prefs: ["sync.freshness"],
	},
	{
		id: "offline-cache",
		section: "sync",
		card: "On this device",
		label: "Save Mail on This Device",
		description: "Keep a copy of your inbox, folders and overview here, so Raven opens fast after a reload.",
		keywords: "offline cache storage indexeddb persist",
		prefs: ["sync.offlineCache"],
	},
	{
		id: "clear-cache",
		section: "sync",
		card: "On this device",
		label: "Clear Saved Mail",
		description: "Delete the copy on this device and download your mail again.",
		keywords: "local cache forget delete storage reset",
	},
	{
		id: "single-key",
		section: "keyboard",
		card: "Shortcuts",
		label: "One-Key Shortcuts",
		description: "Keys like C, J and / work without Ctrl or ⌘. Turn this off if you use a screen reader or press them by accident.",
		keywords: "single hotkeys character keys accessibility",
		prefs: ["keyboard.singleKey"],
	},
	{
		id: "shortcut-list",
		section: "keyboard",
		card: "Shortcuts",
		label: "All Shortcuts",
		keywords: "hotkeys keys keyboard list compose search next previous",
		stack: true,
	},
	{
		id: "tour-voice",
		section: "tour",
		card: "Narration",
		label: "Voice",
		description: "The accent that reads the tour. It's the same on all your devices.",
		keywords: "accent british american english gb us narrator speech tts",
	},
	{
		id: "tour-narration",
		section: "tour",
		card: "Narration",
		label: "Read Steps Aloud",
		description: "Turn this off to read the tour in silence. This only changes this device.",
		keywords: "mute sound audio narration voice speech",
		prefs: ["tour.narration"],
	},
	{
		id: "tour-replay",
		section: "tour",
		card: "Welcome Tour",
		label: "Take the Tour",
		description: "A short walk through Raven. It takes about a minute, and you can skip it anytime.",
		keywords: "onboarding intro guide walkthrough help replay restart resume",
	},
	{
		id: "identity",
		section: "account",
		card: "Signed in",
		label: "Mailbox",
		keywords: "email address provider account",
	},
	{
		id: "sign-out",
		section: "account",
		card: "Signed in",
		label: "Sign Out",
		description: "Sign out and remove your mail from this device.",
		keywords: "log out logout",
	},
	{
		id: "jev-key",
		section: "account",
		card: "Jev",
		label: "Your TypeSafe Key",
		description:
			"Use your own key for Ask Jev and Deep triage. It's kept encrypted with your sign-in on this device, and removed when you sign out.",
		keywords: "byok bring your own api key typesafe jev ai assistant ask triage",
		stack: true,
	},
	{
		id: "subq-key",
		section: "account",
		card: "SubQ",
		label: "Your SubQ Key",
		description:
			"A second engine for Ask and Deep triage. Your own keys come first, then this Raven's keys, and Jev comes before SubQ each time. Your own SubQ key also turns on writing help: thread summaries, reply drafts and a written daily brief. Kept encrypted with your sign-in on this device.",
		keywords: "byok bring your own api key subq snap savant llm ai summary summarize draft reply brief writing",
		stack: true,
	},
	{
		id: "delete-data",
		section: "account",
		card: "Saved data",
		label: "Delete Saved Data",
		description: "Delete what Raven's database holds for this mailbox: rules, blocked senders, reminders, connections and more. You see the list first. It also signs you out of this mailbox. Your mail stays.",
		keywords: "erase remove forget wipe database everything account gdpr personal privacy",
	},
	{
		id: "build",
		section: "about",
		card: "Raven",
		label: "Version",
		keywords: "build release",
	},
	{
		id: "updates",
		section: "about",
		card: "Raven",
		label: "Updates",
		description: "Raven looks for a new version by itself every 6 hours. You can also look now.",
		keywords: "update upgrade check new version latest download install restart",
		desktopOnly: true,
	},
	{
		id: "whats-new",
		section: "about",
		card: "Raven",
		label: "What's New",
		description: "The latest changes to Raven.",
		keywords: "changelog release notes updates history",
		stack: true,
	},
	{
		id: "raven-server",
		section: "about",
		card: "Raven",
		label: "Raven Server",
		description: "The server this app reads your mail through. After a change, you sign in on the new one and choose your settings again. To remove your sign-in and saved mail for this one, sign out first. Then hold your finger on Raven's icon to change the server.",
		keywords: "address host url own self-hosted change",
		androidBridge: 2,
	},
	{
		id: "privacy",
		section: "about",
		card: "Raven",
		label: "Privacy",
		description: "What Raven does with your password and your mail, and who else gets something.",
		keywords: "policy data password personal companies",
	},
	{
		id: "source",
		section: "about",
		card: "Raven",
		label: "Source Code",
		description: "Raven is open source under the AGPL-3.0 license.",
		keywords: "github repository open source license agpl code",
	},
	{
		id: "reset-all",
		section: "about",
		card: "Raven",
		label: "Reset All Settings",
		description: "Set every setting back to its default. Your theme and your mail stay as they are.",
		keywords: "defaults restore clear",
	},
];

export const SETTINGS_BY_ID = new Map(SETTINGS.map((s) => [s.id, s]));

/** Whether this app shows the row: desktop-only rows are hidden on the web. */
export function shown(entry: SettingEntry, desktop = DESKTOP, bridge = 0): boolean {
	return (desktop || !entry.desktopOnly) && bridge >= (entry.androidBridge ?? 0);
}

export function sectionEntries(section: SectionId, bridge = 0): SettingEntry[] {
	return SETTINGS.filter((s) => s.section === section && shown(s, DESKTOP, bridge));
}

export function sectionPrefs(section: SectionId, bridge = 0): PrefKey[] {
	return sectionEntries(section, bridge).flatMap((s) => s.prefs ?? []);
}

/** Every word must appear somewhere in the row's label, description, keywords or section. */
export function searchSettings(query: string, bridge = 0): SettingEntry[] {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return [];
	return SETTINGS.filter((s) => {
		if (!shown(s, DESKTOP, bridge)) return false;
		const hay = `${s.label} ${s.description ?? ""} ${s.keywords ?? ""} ${SECTIONS[s.section].label}`.toLowerCase();
		return terms.every((t) => hay.includes(t));
	});
}

/** Splits `text` into plain and matched runs for <mark>. */
export function highlightParts(text: string, query: string): { text: string; match: boolean }[] {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return [{ text, match: false }];
	const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const re = new RegExp(`(${escaped.join("|")})`, "gi");
	return text
		.split(re)
		.filter(Boolean)
		.map((part) => ({ text: part, match: terms.includes(part.toLowerCase()) }));
}
