import { requestSwitch } from "@/lib/account-pick";
import type { DesktopMailbox, DesktopNewMail } from "@/lib/desktop/bridge";

export type WebNotifyState = "unsupported" | "default" | "granted" | "denied";

type FocusMessage = { kind: "ask" | "here"; id: string };

const CHANNEL = "raven-notify";
const ANSWER_MS = 150;
const ICON = "/apple-icon.png";

let broken = false;
let watching = false;
let asks = 0;
const listeners = new Set<() => void>();

function emit(): void {
	for (const listener of [...listeners]) listener();
}

export function webNotifyState(): WebNotifyState {
	if (typeof window === "undefined" || typeof Notification === "undefined" || broken) return "unsupported";
	return Notification.permission;
}

function watchPermission(): void {
	if (watching || typeof navigator === "undefined" || !navigator.permissions?.query) return;
	watching = true;
	try {
		void navigator.permissions.query({ name: "notifications" }).then(
			(status) => status.addEventListener("change", emit),
			() => undefined,
		);
	} catch {
		watching = false;
	}
}

export function subscribeWebNotify(listener: () => void): () => void {
	watchPermission();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function resetWebNotify(): void {
	broken = false;
	emit();
}

export function noticeText(items: readonly DesktopNewMail[], label?: string): { title: string; body: string } {
	const lines = (first: string) => [first, label].filter(Boolean).join("\n");
	if (items.length === 1) {
		const [item] = items;
		return { title: item!.from || "New message", body: lines(item!.subject || "(no subject)") };
	}
	return { title: `${items.length} new messages`, body: lines([...new Set(items.map((item) => item.from).filter(Boolean))].slice(0, 3).join(", ")) };
}

export function noticePath(items: readonly DesktopNewMail[]): string {
	return items.length === 1 ? `/mail?uid=${encodeURIComponent(items[0]!.uid)}` : "/mail";
}

const MAX_KEPT = 50;
const kept = new Map<Notification, { account: string; uids: Set<string> }>();

export function closeWebNotices(account: string, uids: readonly string[]): void {
	for (const [notice, about] of [...kept]) {
		if (about.account !== account) continue;
		for (const uid of uids) about.uids.delete(uid);
		if (about.uids.size > 0) continue;
		kept.delete(notice);
		notice.close();
	}
}

function show(title: string, options: NotificationOptions, onClick?: () => void, about?: { account: string; uids: readonly string[] }): boolean {
	try {
		const notice = new Notification(title, { icon: ICON, ...options });
		notice.onclick = () => {
			kept.delete(notice);
			window.focus();
			notice.close();
			onClick?.();
		};
		if (about) {
			kept.set(notice, { account: about.account, uids: new Set(about.uids) });
			for (const oldest of kept.keys()) {
				if (kept.size <= MAX_KEPT) break;
				kept.delete(oldest);
			}
		}
		return true;
	} catch {
		broken = true;
		emit();
		return false;
	}
}

export async function askWebNotify(): Promise<WebNotifyState> {
	if (webNotifyState() === "default") {
		try {
			await Notification.requestPermission();
		} catch {
			return webNotifyState();
		}
		emit();
	}
	if (webNotifyState() === "granted") {
		show("Notifications are on", { body: "Raven will tell you here when new mail comes in.", tag: "raven:hello" });
	}
	return webNotifyState();
}

export function answerFocusAsks(): () => void {
	if (typeof BroadcastChannel === "undefined") return () => undefined;
	const channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = (event: MessageEvent<FocusMessage>) => {
		if (event.data?.kind === "ask" && document.hasFocus()) channel.postMessage({ kind: "here", id: event.data.id } satisfies FocusMessage);
	};
	return () => channel.close();
}

export function seenElsewhere(wait = ANSWER_MS): Promise<boolean> {
	if (typeof BroadcastChannel === "undefined") return Promise.resolve(false);
	return new Promise((resolve) => {
		const channel = new BroadcastChannel(CHANNEL);
		const id = `${Date.now()}-${++asks}-${Math.random()}`;
		const done = (seen: boolean) => {
			clearTimeout(timer);
			channel.close();
			resolve(seen);
		};
		const timer = setTimeout(() => done(false), wait);
		channel.onmessage = (event: MessageEvent<FocusMessage>) => {
			if (event.data?.kind === "here" && event.data.id === id) done(true);
		};
		channel.postMessage({ kind: "ask", id } satisfies FocusMessage);
	});
}

export async function showWebNotice(items: readonly DesktopNewMail[], mailbox: DesktopMailbox, named: boolean): Promise<boolean> {
	if (items.length === 0 || webNotifyState() !== "granted") return false;
	if (await seenElsewhere()) return false;
	const { title, body } = noticeText(items, named ? mailbox.label : undefined);
	return show(
		title,
		{ body, tag: `raven:${mailbox.account}:${items[0]!.uid}` },
		() => requestSwitch(mailbox.account, noticePath(items)),
		{ account: mailbox.account, uids: items.map((item) => item.uid) },
	);
}
