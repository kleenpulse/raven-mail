import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";

const React = await import("react");
const { render, screen, cleanup, act } = await import("@testing-library/react");
const { edgePadding, titleBarInset, useEdgePadding } = await import("./use-title-bar-inset");

function fakeOverlay(visible: boolean, height: number) {
	const target = new EventTarget() as EventTarget & { visible: boolean; getTitlebarAreaRect(): DOMRect };
	const state = { visible, height };
	Object.defineProperty(target, "visible", { get: () => state.visible });
	target.getTitlebarAreaRect = () => ({ x: 0, y: 0, width: 800, height: state.visible ? state.height : 0 }) as DOMRect;
	Object.defineProperty(navigator, "windowControlsOverlay", { value: target, configurable: true });
	return {
		set(next: { visible: boolean; height?: number }) {
			state.visible = next.visible;
			if (next.height !== undefined) state.height = next.height;
			act(() => {
				target.dispatchEvent(new Event("geometrychange"));
			});
		},
	};
}

afterEach(() => {
	cleanup();
	delete (navigator as { windowControlsOverlay?: unknown }).windowControlsOverlay;
});

function Probe() {
	const padding = useEdgePadding(8);
	return <span data-testid="pad">{JSON.stringify(padding)}</span>;
}

describe("title bar inset", () => {
	test("is 0 on the web, where there is no overlay", () => {
		expect(titleBarInset()).toBe(0);
		expect(edgePadding(0, 8)).toEqual({ top: 8, right: 8, bottom: 8, left: 8 });
	});

	test("keeps popups below the desktop window's title bar, and follows full screen", () => {
		const overlay = fakeOverlay(true, 32.4);
		expect(titleBarInset()).toBe(33);
		render(<Probe />);
		expect(JSON.parse(screen.getByTestId("pad").textContent!)).toEqual({ top: 41, right: 8, bottom: 8, left: 8 });
		overlay.set({ visible: false });
		expect(JSON.parse(screen.getByTestId("pad").textContent!).top).toBe(8);
		overlay.set({ visible: true, height: 40 });
		expect(JSON.parse(screen.getByTestId("pad").textContent!).top).toBe(48);
	});
});
