/*
 * The page ↔ main bridge (preload.ts exposes it as `window.ravenDesktop`).
 * The page can hand over new-mail news for a system notification; main can
 * send the page somewhere in the app. Everything that crosses is checked
 * here: main never trusts what the page sends, and only sends paths it
 * knows the app has.
 */

export const CHANNELS = {
	notifyNewMail: "raven:notify-new-mail",
	newMailRead: "raven:new-mail-read",
	open: "raven:open",
	mailAppStatus: "raven:mail-app-status",
	mailAppClaim: "raven:mail-app-claim",
	updateState: "raven:update-state",
	updateStateGet: "raven:update-state-get",
	updateAct: "raven:update-act",
	/** page → main: check for an update now and answer the page (`UpdateCheck`), with no dialog. */
	updateCheck: "raven:update-check",
	/** page → main: the title bar's colours, so the window's own buttons match the theme (`TitleBarColors`). */
	titleBarColors: "raven:title-bar-colors",
	/** page → main: open the app menu under the title bar's menu button (`MenuAnchor`). */
	titleBarMenu: "raven:title-bar-menu",
	barAct: "raven:bar-act",
	barHide: "raven:bar-hide",
	ask: "raven:ask",
	askTake: "raven:ask-take",
} as const;

/** The title bar's background and the colour of the window's buttons on it, as `#rrggbb`. */
export type TitleBarColors = { color: string; symbol: string };

const HEX = /^#[0-9a-f]{6}$/i;

export function parseTitleBarColors(payload: unknown): TitleBarColors | null {
	if (!payload || typeof payload !== "object") return null;
	const { color, symbol } = payload as Record<string, unknown>;
	if (typeof color !== "string" || typeof symbol !== "string" || !HEX.test(color) || !HEX.test(symbol)) return null;
	return { color: color.toLowerCase(), symbol: symbol.toLowerCase() };
}

/** Where the app menu opens: the menu button's bottom-left corner, in the page's CSS pixels. */
export type MenuAnchor = { x: number; y: number };

const MAX_ANCHOR = 16_384;

export function parseMenuAnchor(payload: unknown): MenuAnchor | null {
	if (!payload || typeof payload !== "object") return null;
	const { x, y } = payload as Record<string, unknown>;
	const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= MAX_ANCHOR;
	if (!ok(x) || !ok(y)) return null;
	return { x: Math.round(x), y: Math.round(y) };
}

export type NewMail = { uid: string; from: string; subject: string };

export type NewMailbox = { account: string; label: string };

/**
 * Where an update stands, for the page's pill. `available` is for builds that
 * can't install updates themselves (unsigned macOS, the .deb): they link to
 * the release page instead.
 */
export type UpdateState =
	| { kind: "none" }
	| { kind: "downloading"; version: string; percent: number }
	| { kind: "ready"; version: string; notes?: UpdateNotes }
	| { kind: "available"; version: string; notes?: UpdateNotes };

export type UpdateNotes = { headlines: string[]; more: number; fixes: number };

/**
 * What a check the page asked for found. `found`: a newer version, and the
 * state says which one and how far along it is. `off`: this build never checks.
 */
export type UpdateCheck = "current" | "found" | "failed" | "off";

/** What the page's pill can ask for. */
export type UpdateAction = "restart" | "open-release";

export function parseUpdateAction(payload: unknown): UpdateAction | null {
	return payload === "restart" || payload === "open-release" ? payload : null;
}

/**
 * Whether Raven opens email links. On Windows only the user can pick it, in
 * Windows Settings (`viaSettings`), so claiming there opens that page.
 */
export type MailAppStatus = { isDefault: boolean; viaSettings: boolean };

export const MAX_ITEMS = 50;
export const MAX_TEXT = 200;

/** IMAP uids are unsigned 32-bit numbers; the app passes them as strings. */
const UID = /^[1-9]\d{0,9}$/;

const text = (value: unknown): string | null => (typeof value === "string" ? value.slice(0, MAX_TEXT) : null);

/** The items if the whole payload is well formed, else null. */
export function parseNewMail(payload: unknown): NewMail[] | null {
	if (!Array.isArray(payload) || payload.length === 0 || payload.length > MAX_ITEMS) return null;
	const items: NewMail[] = [];
	for (const raw of payload as unknown[]) {
		if (!raw || typeof raw !== "object") return null;
		const { uid, from, subject } = raw as Record<string, unknown>;
		const sender = text(from);
		const title = text(subject);
		if (typeof uid !== "string" || !UID.test(uid) || Number(uid) > 0xffff_ffff || sender === null || title === null) return null;
		items.push({ uid, from: sender, subject: title });
	}
	return items;
}

const ACCOUNT = /^[A-Za-z0-9_-]{22}$/;

export function parseMailbox(payload: unknown): NewMailbox | null | undefined {
	if (payload === undefined || payload === null) return undefined;
	if (typeof payload !== "object") return null;
	const { account, label } = payload as Record<string, unknown>;
	const name = text(label)?.replace(/\s+/g, " ").trim();
	if (typeof account !== "string" || !ACCOUNT.test(account) || !name) return null;
	return { account, label: name };
}

export type ReadMail = { account: string; uids: string[] };

export function parseReadMail(payload: unknown, to: unknown): ReadMail | null {
	if (!Array.isArray(payload) || payload.length === 0 || payload.length > MAX_ITEMS) return null;
	if (typeof to !== "string" || !ACCOUNT.test(to)) return null;
	const uids: string[] = [];
	for (const uid of payload as unknown[]) {
		if (typeof uid !== "string" || !UID.test(uid) || Number(uid) > 0xffff_ffff) return null;
		uids.push(uid);
	}
	return { account: to, uids };
}

export type SenderFrame ={ origin: string; isTop: boolean };

/** Only the app's own top frame may use the bridge: not an email's frame, not another site. */
export function trustedSender(frame: SenderFrame | null | undefined, appOrigin: string | null): boolean {
	return Boolean(frame && appOrigin && frame.isTop && frame.origin === appOrigin);
}

const OPEN_PARAMS: Record<string, ReadonlySet<string>> = {
	"/mail": new Set(["folder", "uid", "mid", "compose", "acct", "q"]),
	"/overview": new Set(["acct"]),
	"/people": new Set(["a", "acct"]),
};

/**
 * `path` as a same-app path main may send the page to, or null. Only the
 * pages and query keys above get through, each key once.
 */
export function openPath(path: string): string | null {
	if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
	let url: URL;
	try {
		url = new URL(path, "http://raven.invalid");
	} catch {
		return null;
	}
	// No "..", "%2e" or other spellings that the URL parser would tidy into an allowed page.
	if (url.origin !== "http://raven.invalid" || url.hash || path.split("?")[0] !== url.pathname) return null;
	const allowed = OPEN_PARAMS[url.pathname];
	if (!allowed) return null;
	const keys = [...url.searchParams.keys()];
	if (keys.some((key) => !allowed.has(key)) || new Set(keys).size !== keys.length) return null;
	return `${url.pathname}${url.search}`;
}

/** Where clicking a notification for these messages goes. */
export function pathForNewMail(items: readonly NewMail[], mailbox?: NewMailbox): string {
	const query = new URLSearchParams(items.length === 1 ? { folder: "INBOX", uid: items[0]!.uid } : {});
	if (mailbox) query.set("acct", mailbox.account);
	const search = query.toString();
	return search ? `/mail?${search}` : "/mail";
}

/** A notification's title and body: one message names its sender, several are counted. */
export function newMailNotice(items: readonly NewMail[], mailbox?: NewMailbox): { title: string; body: string } {
	const lines = (first: string) => [first, mailbox?.label].filter(Boolean).join("\n");
	if (items.length === 1) {
		const [item] = items;
		return { title: item!.from || "New message", body: lines(item!.subject || "(no subject)") };
	}
	return { title: `${items.length} new messages`, body: lines([...new Set(items.map((item) => item.from).filter(Boolean))].slice(0, 3).join(", ")) };
}

export const MAX_QUERY = 200;
export const MAX_QUESTION = 500;
export const MAX_ADDRESS = 320;

const BARE_ADDRESS = /^[^\s@<>",;]+@[^\s@<>",;]+$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const BAR_PAGES = { mail: "/mail", overview: "/overview", people: "/people" } as const;

export type BarPage = keyof typeof BAR_PAGES;

export type BarAction =
	| { kind: "open" }
	| { kind: "page"; account: string; page: BarPage }
	| { kind: "message"; account: string; folder: string; uid: string }
	| { kind: "search"; account: string; query: string }
	| { kind: "person"; account: string; address: string }
	| { kind: "compose"; account: string; to?: string }
	| { kind: "ask"; account: string; question: string };

function line(value: unknown, max: number): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > max || CONTROL.test(trimmed)) return null;
	return trimmed;
}

function address(value: unknown): string | null {
	const text = line(value, MAX_ADDRESS);
	return text && BARE_ADDRESS.test(text) ? text : null;
}

export function parseAccount(payload: unknown): string | null {
	return typeof payload === "string" && ACCOUNT.test(payload) ? payload : null;
}

export function parseBarAction(payload: unknown): BarAction | null {
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
	const raw = payload as Record<string, unknown>;
	if (raw.kind === "open") return { kind: "open" };
	const account = parseAccount(raw.account);
	if (!account) return null;
	switch (raw.kind) {
		case "page":
			return typeof raw.page === "string" && Object.hasOwn(BAR_PAGES, raw.page) ? { kind: "page", account, page: raw.page as BarPage } : null;
		case "message": {
			const folder = line(raw.folder, MAX_TEXT);
			if (!folder || typeof raw.uid !== "string" || !UID.test(raw.uid) || Number(raw.uid) > 0xffff_ffff) return null;
			return { kind: "message", account, folder, uid: raw.uid };
		}
		case "search": {
			const query = line(raw.query, MAX_QUERY);
			return query ? { kind: "search", account, query } : null;
		}
		case "person": {
			const who = address(raw.address);
			return who ? { kind: "person", account, address: who } : null;
		}
		case "compose": {
			if (raw.to === undefined) return { kind: "compose", account };
			const to = address(raw.to);
			return to ? { kind: "compose", account, to } : null;
		}
		case "ask": {
			const question = line(raw.question, MAX_QUESTION);
			return question ? { kind: "ask", account, question } : null;
		}
		default:
			return null;
	}
}

function barQuery(action: Exclude<BarAction, { kind: "open" | "ask" | "page" }>): Record<string, string> {
	switch (action.kind) {
		case "message":
			return { folder: action.folder, uid: action.uid };
		case "search":
			return { q: action.query };
		case "person":
			return { a: action.address };
		case "compose":
			return { compose: `mailto:${action.to ? encodeURIComponent(action.to) : ""}` };
	}
}

export function barPath(action: BarAction): string | null {
	if (action.kind === "open" || action.kind === "ask") return null;
	const page = action.kind === "page" ? BAR_PAGES[action.page] : action.kind === "person" ? BAR_PAGES.people : BAR_PAGES.mail;
	const query = new URLSearchParams(action.kind === "page" ? {} : barQuery(action));
	query.set("acct", action.account);
	return openPath(`${page}?${query}`);
}
