import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";

const React = await import("react");
const { render, screen, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TitleBar } = await import("./title-bar");

function installDesktopOverlay() {
	const target = new EventTarget() as EventTarget & { visible: boolean; getTitlebarAreaRect(): DOMRect };
	Object.defineProperty(target, "visible", { get: () => true });
	target.getTitlebarAreaRect = () => ({ x: 0, y: 0, width: 800, height: 32 }) as DOMRect;
	Object.defineProperty(navigator, "windowControlsOverlay", { value: target, configurable: true });
	const anchors: { x: number; y: number }[] = [];
	window.ravenDesktop = {
		titleBar: {
			colors: () => {},
			menu: (anchor: { x: number; y: number }) => anchors.push(anchor),
		},
	} as never;
	return anchors;
}

afterEach(() => {
	cleanup();
	delete (navigator as { windowControlsOverlay?: unknown }).windowControlsOverlay;
	delete window.ravenDesktop;
});

describe("TitleBar", () => {
	test("shows Menu in Raven's tooltip instead of a native title and opens the menu on click", async () => {
		const anchors = installDesktopOverlay();
		const { container } = render(
			<TooltipProvider delay={0}>
				<TitleBar />
			</TooltipProvider>,
		);

		const menu = await screen.findByRole("button", { name: "Menu" });
		expect(container.querySelector("[title]")).toBeNull();

		fireEvent.focus(menu);
		await waitFor(() => {
			const popup = document.querySelector("[data-slot='tooltip-content']");
			expect(popup?.textContent).toBe("Menu");
		});

		fireEvent.click(menu);
		expect(anchors.length).toBe(1);
	});
});
