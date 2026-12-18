import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasTray, onAllWindowsClosed, onQuerySessionEnd, onSessionEnd, onWindowClose, showTrayHint, type Lifecycle } from "./lifecycle";
import { DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings } from "./settings";

const state = (over: Partial<Lifecycle> = {}): Lifecycle => ({ keepRunning: true, quitting: false, platform: "win32", ...over });

describe("closing the window", () => {
	test("hides it while keep-running is on, on every OS", () => {
		for (const platform of ["win32", "linux", "darwin"] as const) expect(onWindowClose(state({ platform }))).toBe("hide");
	});

	test("closes it when keep-running is off", () => {
		expect(onWindowClose(state({ keepRunning: false }))).toBe("close");
	});

	test("always closes once quitting has started", () => {
		expect(onWindowClose(state({ quitting: true }))).toBe("close");
		expect(onWindowClose(state({ quitting: true, platform: "darwin" }))).toBe("close");
	});
});

describe("after the last window closed", () => {
	test("Windows and Linux quit unless keep-running holds them", () => {
		expect(onAllWindowsClosed(state({ keepRunning: false }))).toBe("quit");
		expect(onAllWindowsClosed(state({ platform: "linux", keepRunning: false }))).toBe("quit");
		expect(onAllWindowsClosed(state())).toBe("stay");
		expect(onAllWindowsClosed(state({ quitting: true }))).toBe("quit");
	});

	test("macOS stays in the Dock", () => {
		expect(onAllWindowsClosed(state({ platform: "darwin", keepRunning: false }))).toBe("stay");
	});
});

describe("tray", () => {
	test("Windows and Linux only", () => {
		expect(hasTray("win32")).toBe(true);
		expect(hasTray("linux")).toBe(true);
		expect(hasTray("darwin")).toBe(false);
	});

	test("the hint shows once, on the first hide, where there is a tray", () => {
		expect(showTrayHint(state(), "hide", false)).toBe(true);
		expect(showTrayHint(state(), "hide", true)).toBe(false);
		expect(showTrayHint(state(), "close", false)).toBe(false);
		expect(showTrayHint(state({ platform: "darwin" }), "hide", false)).toBe(false);
	});
});

describe("settings", () => {
	test("defaults: keep running, no hint yet", () => {
		expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
		expect(DEFAULT_SETTINGS).toEqual({ keepRunning: true, trayHintShown: false, barShortcut: "alt-shift-space", barHintShown: false });
	});

	test("the Raven bar's shortcut is one of the known choices or off, never free text", () => {
		expect(parseSettings('{"barShortcut":"alt-shift-m","barHintShown":true}')).toEqual({ ...DEFAULT_SETTINGS, barShortcut: "alt-shift-m", barHintShown: true });
		expect(parseSettings('{"barShortcut":"off"}').barShortcut).toBe("off");
		for (const bad of ['{"barShortcut":"Control+Alt+Delete"}', '{"barShortcut":"Alt+Shift+Space"}', '{"barShortcut":1}', '{"barShortcut":null}', '{"barShortcut":["off"]}', '{"barHintShown":"yes"}']) {
			expect(parseSettings(bad)).toEqual(DEFAULT_SETTINGS);
		}
	});

	test("keeps known keys of the right type, ignores the rest", () => {
		expect(parseSettings('{"keepRunning":false,"trayHintShown":true,"extra":1}')).toEqual({ ...DEFAULT_SETTINGS, keepRunning: false, trayHintShown: true });
		expect(parseSettings('{"keepRunning":"no"}')).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings("not json")).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings("null")).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings("[]")).toEqual(DEFAULT_SETTINGS);
	});

	test("remembers the page's title bar colours, and drops ones that aren't colours", () => {
		const titleBar = { color: "#f3f3f1", symbol: "#55554f" };
		expect(parseSettings(JSON.stringify({ titleBar })).titleBar).toEqual(titleBar);
		expect(parseSettings('{"titleBar":{"color":"#F3F3F1","symbol":"#55554F"}}').titleBar).toEqual(titleBar);
		for (const bad of ['{"titleBar":"#f3f3f1"}', '{"titleBar":{"color":"red","symbol":"#000000"}}', '{"titleBar":{"color":"#fff;}body{display:none","symbol":"#000000"}}', '{"titleBar":null}']) {
			expect(parseSettings(bad)).toEqual(DEFAULT_SETTINGS);
			expect("titleBar" in parseSettings(bad)).toBe(false);
		}
	});

	test("round trip through settings.json", () => {
		const dir = mkdtempSync(join(tmpdir(), "raven-settings-"));
		try {
			expect(loadSettings(dir)).toEqual(DEFAULT_SETTINGS);
			const saved = { keepRunning: false, trayHintShown: true, barShortcut: "off" as const, barHintShown: true };
			saveSettings(dir, saved);
			expect(loadSettings(dir)).toEqual(saved);
			expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"))).toEqual(saved);
			writeFileSync(join(dir, "settings.json"), "{broken");
			expect(loadSettings(dir)).toEqual(DEFAULT_SETTINGS);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("Windows ending the session", () => {
	test("a shutdown or log-off is held so Raven can quit cleanly first", () => {
		expect(onQuerySessionEnd(["shutdown"], false)).toBe("hold");
		expect(onQuerySessionEnd(["logoff"], false)).toBe("hold");
		expect(onQuerySessionEnd(["close-app", "logoff"], false)).toBe("hold");
	});

	test("a forced shutdown can't be held, so it isn't", () => {
		expect(onQuerySessionEnd(["critical"], false)).toBe("allow");
		expect(onQuerySessionEnd(["critical", "logoff"], false)).toBe("allow");
	});

	test("an installer closing apps is let through and quits once the session ends", () => {
		expect(onQuerySessionEnd(["close-app"], false)).toBe("allow");
		expect(onSessionEnd(["close-app"])).toBe("quit");
	});

	test("nothing is held once Raven has stopped", () => {
		expect(onQuerySessionEnd(["shutdown"], true)).toBe("allow");
	});

	test("a shutdown that reaches the end anyway is only logged", () => {
		expect(onSessionEnd(["shutdown"])).toBe("ending");
		expect(onSessionEnd(["critical", "logoff"])).toBe("ending");
		expect(onSessionEnd([])).toBe("ending");
	});
});
