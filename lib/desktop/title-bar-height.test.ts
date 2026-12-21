import { afterEach, describe, expect, test } from "bun:test";
import { titleBarHeight } from "./title-bar-height";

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
