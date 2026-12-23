import type { AndroidNotice } from "@/lib/android/notice";
import { MAX_FILES } from "@/lib/mail/send-limits";

export const ANDROID_PLUGIN = "RavenShell";
export const ANDROID_BRIDGE = 2;
export const ANDROID_CHECK_MINUTES = 15;

export type AndroidNotices = "granted" | "denied" | "prompt";

export type AndroidInfo = { bridge: number; version: string; notices: AndroidNotices };

export type AndroidWatch = {
	enabled: boolean;
	minutes: number;
	kinds: readonly string[];
	accounts: readonly string[];
	hideOnLock: boolean;
};

export type AndroidTarget = { path: string } | { compose: string; files: readonly string[] };

export type AndroidFilePart = {
	id: string;
	index: number;
	last: boolean;
	open: boolean;
	name: string;
	type: string;
	data: string;
};

export type AndroidFileResult = "downloads" | "app" | "opened";

export type AndroidSharedPart = Pick<AndroidFilePart, "name" | "type" | "last" | "data">;

type Listener = { remove(): unknown };

type CapacitorGlobal = {
	getPlatform?(): string;
	isPluginAvailable?(name: string): boolean;
	nativePromise?(plugin: string, method: string, options?: unknown): Promise<unknown>;
	addListener?(plugin: string, event: string, callback: (data: unknown) => void): Listener;
};

declare global {
	interface Window {
		Capacitor?: CapacitorGlobal;
	}
}

export type RavenAndroid = {
	info(): Promise<AndroidInfo | null>;
	askNotices(): Promise<AndroidNotices>;
	notify(notice: AndroidNotice): void;
	read(account: string, uids: readonly string[]): void;
	watch(watch: AndroidWatch): void;
	seen(account: string, uid: string): void;
	openOutside(url: string): void;
	theme(dark: boolean, color: string): void;
	file(part: AndroidFilePart): Promise<AndroidFileResult>;
	shared(id: string, index: number): Promise<AndroidSharedPart>;
	changeServer(): void;
	onOpen(callback: (target: AndroidTarget) => void): () => void;
};

const NOTICES: readonly AndroidNotices[] = ["granted", "denied", "prompt"];

export function parseNotices(payload: unknown): AndroidNotices {
	const value = payload && typeof payload === "object" ? (payload as Record<string, unknown>).notices : payload;
	return NOTICES.includes(value as AndroidNotices) ? (value as AndroidNotices) : "denied";
}

export function parseInfo(payload: unknown): AndroidInfo | null {
	if (!payload || typeof payload !== "object") return null;
	const { bridge, version } = payload as Record<string, unknown>;
	if (typeof bridge !== "number" || !Number.isInteger(bridge) || bridge < 1) return null;
	return { bridge, version: typeof version === "string" ? version.slice(0, 40) : "", notices: parseNotices(payload) };
}

export function parseOpen(payload: unknown): AndroidTarget | null {
	if (!payload || typeof payload !== "object") return null;
	const { path, compose, files } = payload as Record<string, unknown>;
	if (typeof compose === "string") {
		const ids = Array.isArray(files) ? files.filter((id): id is string => typeof id === "string") : [];
		return { compose, files: ids.slice(0, MAX_FILES) };
	}
	return typeof path === "string" ? { path } : null;
}

export function parseFileResult(payload: unknown): AndroidFileResult {
	const where = payload && typeof payload === "object" ? (payload as Record<string, unknown>).where : null;
	return where === "app" || where === "opened" ? where : "downloads";
}

export function parseSharedPart(payload: unknown): AndroidSharedPart {
	const { name, type, last, data } = (payload ?? {}) as Record<string, unknown>;
	if (typeof name !== "string" || typeof last !== "boolean" || typeof data !== "string") throw new Error("The phone sent a file Raven can't read.");
	return { name: name || "file", type: typeof type === "string" ? type : "", last, data };
}

function shell(): Required<Pick<CapacitorGlobal, "nativePromise" | "addListener">> | undefined {
	if (typeof window === "undefined") return undefined;
	const cap = window.Capacitor;
	if (!cap?.nativePromise || !cap.addListener || cap.getPlatform?.() !== "android") return undefined;
	if (cap.isPluginAvailable && !cap.isPluginAvailable(ANDROID_PLUGIN)) return undefined;
	return { nativePromise: cap.nativePromise.bind(cap), addListener: cap.addListener.bind(cap) };
}

export function ravenAndroid(): RavenAndroid | undefined {
	const cap = shell();
	if (!cap) return undefined;
	const ask = (method: string, options?: unknown) => cap.nativePromise(ANDROID_PLUGIN, method, options);
	const tell = (method: string, options?: unknown) => void ask(method, options).catch(() => undefined);
	return {
		info: () => ask("info").then(parseInfo, () => null),
		askNotices: () => ask("askNotices").then(parseNotices, () => "denied" as const),
		notify: (notice) => tell("showNotice", notice),
		read: (account, uids) => tell("read", { account, uids: [...uids] }),
		watch: (watch) => tell("watch", { ...watch, kinds: [...watch.kinds], accounts: [...watch.accounts] }),
		seen: (account, uid) => tell("seen", { account, uid }),
		openOutside: (url) => tell("openOutside", { url }),
		theme: (dark, color) => tell("theme", { dark, color }),
		file: (part) => ask("file", part).then(parseFileResult),
		shared: (id, index) => ask("shared", { id, index }).then(parseSharedPart),
		changeServer: () => tell("changeServer"),
		onOpen: (callback) => {
			const listener = cap.addListener(ANDROID_PLUGIN, "open", (data) => {
				const target = parseOpen(data);
				if (target) callback(target);
			});
			return () => void listener.remove();
		},
	};
}
