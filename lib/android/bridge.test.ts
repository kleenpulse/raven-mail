import { afterEach, describe, expect, test } from "bun:test";
import { MAX_FILES } from "@/lib/mail/send-limits";
import { ANDROID_PLUGIN, parseInfo, parseFileResult, parseNotices, parseOpen, parseSharedPart, ravenAndroid } from "./bridge";

type Call = { plugin: string; method: string; options: unknown };

function fakeShell(answers: Record<string, unknown> = {}, opts: { platform?: string; available?: boolean; fail?: boolean } = {}) {
	const calls: Call[] = [];
	const listeners = new Map<string, (data: unknown) => void>();
	let removed = 0;
	(globalThis as { window?: unknown }).window = {
		Capacitor: {
			getPlatform: () => opts.platform ?? "android",
			isPluginAvailable: () => opts.available ?? true,
			nativePromise: (plugin: string, method: string, options: unknown) => {
				calls.push({ plugin, method, options });
				return opts.fail ? Promise.reject(new Error("unimplemented")) : Promise.resolve(answers[method]);
			},
			addListener: (_plugin: string, event: string, callback: (data: unknown) => void) => {
				listeners.set(event, callback);
				return { remove: () => void removed++ };
			},
		},
	};
	return { calls, emit: (event: string, data: unknown) => listeners.get(event)?.(data), removed: () => removed };
}

afterEach(() => {
	delete (globalThis as { window?: unknown }).window;
});

describe("parsing what the shell says", () => {
	test("info needs a bridge version and falls back to denied notices", () => {
		expect(parseInfo({ bridge: 1, version: "0.24.0", notices: "granted" })).toEqual({ bridge: 1, version: "0.24.0", notices: "granted" });
		expect(parseInfo({ bridge: 2 })).toEqual({ bridge: 2, version: "", notices: "denied" });
		for (const bad of [null, "x", {}, { bridge: "1" }, { bridge: 0 }, { bridge: 1.5 }]) expect(parseInfo(bad)).toBeNull();
	});

	test("notices are one of three states", () => {
		expect(parseNotices({ notices: "prompt" })).toBe("prompt");
		expect(parseNotices("granted")).toBe("granted");
		expect(parseNotices({ notices: "always" })).toBe("denied");
		expect(parseNotices(undefined)).toBe("denied");
	});

	test("an open event carries a path, a compose link, or nothing", () => {
		expect(parseOpen({ path: "/mail?uid=4" })).toEqual({ path: "/mail?uid=4" });
		expect(parseOpen({ compose: "mailto:ada@example.com" })).toEqual({ compose: "mailto:ada@example.com", files: [] });
		for (const bad of [null, "x", {}, { path: 4 }, { compose: null }]) expect(parseOpen(bad)).toBeNull();
	});

	test("shared files come along as ids, never more than a message can hold", () => {
		expect(parseOpen({ compose: "mailto:", files: ["a", 7, null, "b"] })).toEqual({ compose: "mailto:", files: ["a", "b"] });
		expect(parseOpen({ compose: "mailto:", files: "a" })).toEqual({ compose: "mailto:", files: [] });
		const many = Array.from({ length: MAX_FILES + 5 }, (_, i) => `id-${i}`);
		expect(parseOpen({ compose: "mailto:", files: many })).toEqual({ compose: "mailto:", files: many.slice(0, MAX_FILES) });
	});

	test("a piece of a shared file is whole or it is refused", () => {
		const part = { name: "cat.jpg", type: "image/jpeg", last: true, data: "aGk=" };
		expect(parseSharedPart(part)).toEqual(part);
		expect(parseSharedPart({ ...part, name: "", type: 4, extra: 1 })).toEqual({ ...part, name: "file", type: "" });
		for (const bad of [undefined, null, "x", {}, { ...part, name: 1 }, { ...part, last: "yes" }, { ...part, data: null }]) {
			expect(() => parseSharedPart(bad)).toThrow("can't read");
		}
	});

	test("a file ends in Downloads unless the shell says otherwise", () => {
		expect(parseFileResult({ where: "app" })).toBe("app");
		expect(parseFileResult({ where: "opened" })).toBe("opened");
		expect(parseFileResult({ where: "downloads" })).toBe("downloads");
		expect(parseFileResult(undefined)).toBe("downloads");
	});
});

describe("ravenAndroid", () => {
	test("is missing on the web, on the server and on other platforms", () => {
		expect(ravenAndroid()).toBeUndefined();
		(globalThis as { window?: unknown }).window = {};
		expect(ravenAndroid()).toBeUndefined();
		fakeShell({}, { platform: "ios" });
		expect(ravenAndroid()).toBeUndefined();
		fakeShell({}, { available: false });
		expect(ravenAndroid()).toBeUndefined();
	});

	test("every call goes to the one plugin", async () => {
		const shell = fakeShell({ info: { bridge: 1, version: "0.24.0", notices: "prompt" }, askNotices: { notices: "granted" } });
		const android = ravenAndroid()!;
		expect(await android.info()).toEqual({ bridge: 1, version: "0.24.0", notices: "prompt" });
		expect(await android.askNotices()).toBe("granted");
		android.seen("acct", "41");
		android.read("acct", ["40", "41"]);
		android.openOutside("https://example.com/");
		android.watch({ enabled: true, minutes: 15, kinds: ["important"], accounts: ["acct"], hideOnLock: true });
		android.changeServer();
		expect(shell.calls.every((call) => call.plugin === ANDROID_PLUGIN)).toBe(true);
		expect(shell.calls.map((call) => call.method)).toEqual(["info", "askNotices", "seen", "read", "openOutside", "watch", "changeServer"]);
		expect(shell.calls[3]!.options).toEqual({ account: "acct", uids: ["40", "41"] });
		expect(shell.calls[5]!.options).toEqual({ enabled: true, minutes: 15, kinds: ["important"], accounts: ["acct"], hideOnLock: true });
		expect(shell.calls[6]!.options).toBeUndefined();
	});

	test("a shared file is asked for by its id, one piece at a time", async () => {
		const part = { name: "cat.jpg", type: "image/jpeg", last: false, data: "aGk=" };
		const shell = fakeShell({ shared: part });
		expect(await ravenAndroid()!.shared("id-1", 2)).toEqual(part);
		expect(shell.calls).toEqual([{ plugin: ANDROID_PLUGIN, method: "shared", options: { id: "id-1", index: 2 } }]);
		fakeShell({}, { fail: true });
		await expect(ravenAndroid()!.shared("id-1", 0)).rejects.toThrow("unimplemented");
	});

	test("an older shell that lacks a call does not break the page", async () => {
		fakeShell({}, { fail: true });
		const android = ravenAndroid()!;
		expect(await android.info()).toBeNull();
		expect(await android.askNotices()).toBe("denied");
		expect(() => android.notify({ title: "a", body: "b", tag: "t", path: "/mail", account: "acct", uids: ["1"] })).not.toThrow();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});

	test("open events reach the page until it stops listening", () => {
		const shell = fakeShell();
		const seen: unknown[] = [];
		const stop = ravenAndroid()!.onOpen((target) => seen.push(target));
		shell.emit("open", { path: "/mail?uid=7" });
		shell.emit("open", { compose: "mailto:ada@example.com" });
		shell.emit("open", { nope: true });
		expect(seen).toEqual([{ path: "/mail?uid=7" }, { compose: "mailto:ada@example.com", files: [] }]);
		stop();
		expect(shell.removed()).toBe(1);
	});
});
