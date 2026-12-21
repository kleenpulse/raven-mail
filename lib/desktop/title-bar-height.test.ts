import { afterEach, describe, expect, test } from "bun:test";
import { onTitleBarChange, titleBarHeight } from "./title-bar-height";

const real = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setNavigator(value: unknown) {
	Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
}

afterEach(() => {
	if (real) Object.defineProperty(globalThis, "navigator", real);
	else Reflect.deleteProperty(globalThis, "navigator");
});

describe("titleBarHeight", () => {
	test("is the height of the window-controls overlay while it shows", () => {
		setNavigator({ windowControlsOverlay: { visible: true, getTitlebarAreaRect: () => ({ height: 32 }) } });
		expect(titleBarHeight()).toBe(32);
	});

	test("is 0 while the overlay is hidden, as in full screen", () => {
		setNavigator({ windowControlsOverlay: { visible: false, getTitlebarAreaRect: () => ({ height: 32 }) } });
		expect(titleBarHeight()).toBe(0);
	});

	test("is 0 in a browser with no overlay", () => {
		setNavigator({});
		expect(titleBarHeight()).toBe(0);
	});

	test("is 0 where there is no navigator", () => {
		setNavigator(undefined);
		expect(titleBarHeight()).toBe(0);
	});
});

describe("onTitleBarChange", () => {
	test("calls the listener when the overlay changes, until it is turned off", () => {
		const overlay = Object.assign(new EventTarget(), { visible: true, getTitlebarAreaRect: () => ({ height: 32 }) });
		setNavigator({ windowControlsOverlay: overlay });
		let calls = 0;
		const off = onTitleBarChange(() => {
			calls += 1;
		});
		overlay.dispatchEvent(new Event("geometrychange"));
		expect(calls).toBe(1);
		off();
		overlay.dispatchEvent(new Event("geometrychange"));
		expect(calls).toBe(1);
	});

	test("does nothing in a browser with no overlay", () => {
		setNavigator({});
		const off = onTitleBarChange(() => {
			throw new Error("called");
		});
		expect(off).not.toThrow();
	});
});
