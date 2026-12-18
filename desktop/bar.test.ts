import { describe, expect, test } from "bun:test";
import {
	ASK_TTL_MS,
	BAR_SHORTCUTS,
	BAR_SIZE,
	BAR_TAKEN_NOTE,
	barAccelerator,
	barBounds,
	barMenu,
	barNotice,
	barShortcutLabel,
	DEFAULT_BAR_SHORTCUT,
	isBarUrl,
	parseBarShortcut,
	takeAsk,
	type BarMenuItem,
	type BarShortcutId,
} from "./bar";

const ORIGIN = "http://127.0.0.1:41234";

describe("barBounds", () => {
	test("sits in the middle of the screen, in its upper part", () => {
		expect(barBounds({ x: 0, y: 0, width: 1920, height: 1040 })).toEqual({ x: 620, y: 187, ...BAR_SIZE });
	});

	test("uses the screen the area belongs to, wherever it starts", () => {
		expect(barBounds({ x: -1280, y: 200, width: 1280, height: 984 })).toEqual({ x: -980, y: 377, ...BAR_SIZE });
	});

	test("never leaves a screen smaller than itself", () => {
		const area = { x: 10, y: 20, width: 500, height: 300 };
		const bounds = barBounds(area);
		expect(bounds).toEqual({ x: 10, y: 20, width: 500, height: 300 });
		const short = barBounds({ x: 0, y: 0, width: 800, height: 460 });
		expect(short.y).toBe(10);
		expect(short.y + short.height).toBeLessThanOrEqual(460);
	});
});

describe("isBarUrl", () => {
	test("only the bar's own page on the app's origin", () => {
		expect(isBarUrl(`${ORIGIN}/bar`, ORIGIN)).toBe(true);
		expect(isBarUrl(`${ORIGIN}/bar?x=1`, ORIGIN)).toBe(true);
	});

	test("refuses other pages, other origins and odd spellings", () => {
		for (const bad of [
			`${ORIGIN}/mail`,
			`${ORIGIN}/bar/`,
			`${ORIGIN}/bar/x`,
			`${ORIGIN}/login`,
			`${ORIGIN}/barn`,
			"http://127.0.0.1:41235/bar",
			"https://127.0.0.1:41234/bar",
			"http://localhost:41234/bar",
			"http://evil.test/bar",
			`http://user:pw@127.0.0.1:41234/bar`,
			"javascript:alert(1)",
			"data:text/html,<p>bar</p>",
			"file:///bar",
			"/bar",
			"",
		]) {
			expect(isBarUrl(bad, ORIGIN)).toBe(false);
		}
	});

	test("refuses everything before the server is up", () => {
		expect(isBarUrl(`${ORIGIN}/bar`, null)).toBe(false);
	});
});

describe("the shortcut choices", () => {
	test("the default is one of the choices", () => {
		expect(BAR_SHORTCUTS.map((shortcut) => shortcut.id)).toContain(DEFAULT_BAR_SHORTCUT as never);
		expect(barAccelerator(DEFAULT_BAR_SHORTCUT)).toBe("Alt+Shift+Space");
	});

	test("an unknown saved value falls back to the default; off stays off", () => {
		expect(parseBarShortcut("alt-shift-m")).toBe("alt-shift-m");
		expect(parseBarShortcut("off")).toBe("off");
		for (const bad of [undefined, null, "", "Alt+Shift+Space", "CommandOrControl+Q", 3, {}, ["off"]]) {
			expect(parseBarShortcut(bad)).toBe(DEFAULT_BAR_SHORTCUT);
		}
	});

	test("off has no accelerator, so nothing is registered", () => {
		expect(barAccelerator("off")).toBeNull();
		expect(barAccelerator("nope" as BarShortcutId)).toBeNull();
	});

	test("every accelerator has a modifier and is spelled the way Electron reads it", () => {
		for (const shortcut of BAR_SHORTCUTS) {
			expect(shortcut.accelerator).toMatch(/^(?:(?:Alt|Shift|Control)\+){2}(?:Space|[A-Z])$/);
		}
	});

	test("is named the way each system names its keys", () => {
		expect(barShortcutLabel("alt-shift-space", "win32")).toBe("Alt+Shift+Space");
		expect(barShortcutLabel("alt-shift-space", "linux")).toBe("Alt+Shift+Space");
		expect(barShortcutLabel("alt-shift-space", "darwin")).toBe("Option+Shift+Space");
		expect(barShortcutLabel("ctrl-shift-space", "win32")).toBe("Ctrl+Shift+Space");
		expect(barShortcutLabel("ctrl-shift-space", "darwin")).toBe("Control+Shift+Space");
		expect(barShortcutLabel("off", "win32")).toBeNull();
	});
});

describe("barMenu", () => {
	const build = (shortcut: BarShortcutId, state: "on" | "off" | "taken", platform: NodeJS.Platform = "win32") => {
		const calls: string[] = [];
		const items = barMenu({ shortcut, state, platform }, { open: () => void calls.push("open"), choose: (id) => void calls.push(id) });
		const [open, pick] = items as [BarMenuItem, BarMenuItem];
		return { calls, open, choices: pick.submenu ?? [], pick };
	};

	test("names the shortcut on the open item while it works", () => {
		expect(build("alt-shift-space", "on").open.label).toBe("Open the Raven bar (Alt+Shift+Space)");
		expect(build("alt-shift-space", "on", "darwin").open.label).toBe("Open the Raven bar (Option+Shift+Space)");
	});

	test("names no shortcut when it is off or another app has it", () => {
		expect(build("off", "off").open.label).toBe("Open the Raven bar");
		expect(build("alt-shift-space", "taken").open.label).toBe("Open the Raven bar");
		expect(build("alt-shift-space", "off").open.label).toBe("Open the Raven bar");
	});

	test("lists every choice and Off, with one ticked", () => {
		const { choices } = build("alt-shift-m", "on");
		expect(choices.map((item) => item.label)).toEqual(["Alt+Shift+Space", "Alt+Shift+M", "Ctrl+Shift+Space", "Off"]);
		expect(choices.map((item) => item.checked)).toEqual([false, true, false, false]);
		expect(choices.every((item) => item.type === "radio")).toBe(true);
		expect(build("off", "off").choices.map((item) => item.checked)).toEqual([false, false, false, true]);
	});

	test("says so on the chosen item when another app has the shortcut", () => {
		const { choices } = build("alt-shift-space", "taken");
		expect(choices[0]!.label).toBe(`Alt+Shift+Space (${BAR_TAKEN_NOTE})`);
		expect(choices[1]!.label).toBe("Alt+Shift+M");
	});

	test("clicks reach the right action", () => {
		const { calls, open, choices } = build("alt-shift-space", "on");
		open.click?.();
		choices[1]!.click?.();
		choices[3]!.click?.();
		expect(calls).toEqual(["open", "alt-shift-m", "off"]);
	});
});

describe("barNotice", () => {
	test("says which keys open the bar and where to change them", () => {
		const notice = barNotice("alt-shift-space", "on", "darwin");
		expect(notice?.title).toBe("The Raven bar is ready.");
		expect(notice?.body).toContain("Option+Shift+Space");
		expect(notice?.body).toContain("turn it off");
	});

	test("says when another app has the keys", () => {
		const notice = barNotice("alt-shift-m", "taken", "win32");
		expect(notice?.title).toBe("Raven couldn't use Alt+Shift+M.");
		expect(notice?.body).toContain("Another app has it");
	});

	test("points at the menu each system has", () => {
		expect(barNotice("alt-shift-m", "taken", "win32")?.body).toContain("Raven's File menu or its tray menu");
		expect(barNotice("alt-shift-m", "on", "linux")?.body).toContain("Raven's File menu or its tray menu");
		expect(barNotice("alt-shift-m", "on", "darwin")?.body).toContain("in the Raven menu.");
	});

	test("says nothing when the shortcut is off", () => {
		expect(barNotice("off", "off", "win32")).toBeNull();
		expect(barNotice("alt-shift-space", "off", "win32")).toBeNull();
	});
});

describe("takeAsk", () => {
	const A = "a".repeat(22);
	const B = "b".repeat(22);
	const pending = { account: A, question: "who is waiting on me?", at: 1_000 };

	test("nothing waiting gives nothing", () => {
		expect(takeAsk(null, A, 5_000)).toEqual({ handoff: null, pending: null });
	});

	test("the right mailbox gets the question once", () => {
		const first = takeAsk(pending, A, 2_000);
		expect(first).toEqual({ handoff: { question: "who is waiting on me?" }, pending: null });
		expect(takeAsk(first.pending, A, 2_100).handoff).toBeNull();
	});

	test("another mailbox is told which one to switch to, and the question waits", () => {
		const other = takeAsk(pending, B, 2_000);
		expect(other).toEqual({ handoff: { account: A }, pending });
		expect("question" in other.handoff!).toBe(false);
		expect(takeAsk(other.pending, A, 2_500).handoff).toEqual({ question: "who is waiting on me?" });
	});

	test("an old question is dropped, never asked late", () => {
		expect(takeAsk(pending, A, 1_000 + ASK_TTL_MS)).toEqual({ handoff: { question: "who is waiting on me?" }, pending: null });
		expect(takeAsk(pending, A, 1_001 + ASK_TTL_MS)).toEqual({ handoff: null, pending: null });
		expect(takeAsk(pending, B, 1_001 + ASK_TTL_MS)).toEqual({ handoff: null, pending: null });
	});

	test("a clock that went backwards drops it too", () => {
		expect(takeAsk(pending, A, 500)).toEqual({ handoff: null, pending: null });
	});
});
