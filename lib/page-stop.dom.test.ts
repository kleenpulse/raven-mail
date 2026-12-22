import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";

const { installShell, showPage, touchScreen } = await import("@/test/helpers/phone");
const { onPageStop } = await import("./page-stop");

let stop = () => {};

afterEach(() => {
	stop();
	touchScreen(false);
	delete window.Capacitor;
	showPage("visible");
});

function count() {
	const seen = { runs: 0 };
	stop = onPageStop(() => void seen.runs++);
	return seen;
}

describe("onPageStop", () => {
	test("runs when a phone hides the page, and not when it comes back", () => {
		touchScreen(true);
		const seen = count();
		showPage("hidden");
		expect(seen.runs).toBe(1);
		showPage("visible");
		expect(seen.runs).toBe(1);
	});

	test("runs in the Android app even with a mouse", () => {
		installShell();
		const seen = count();
		showPage("hidden");
		expect(seen.runs).toBe(1);
	});

	test("does nothing on a computer, where a hidden tab keeps running", () => {
		const seen = count();
		showPage("hidden");
		expect(seen.runs).toBe(0);
	});

	test("stops when asked", () => {
		touchScreen(true);
		const seen = count();
		stop();
		showPage("hidden");
		expect(seen.runs).toBe(0);
	});
});
