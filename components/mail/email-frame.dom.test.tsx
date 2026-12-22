import "@/test/dom";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

const { render, cleanup, waitFor } = await import("@testing-library/react");
const { EmailFrame } = await import("./email-frame");
const { useComposeStore } = await import("@/lib/store/compose");
const { installShell } = await import("@/test/helpers/phone");

const MAIL = [
	'<a id="web" href="https://example.com/a?b=1"><b>Read more</b></a>',
	'<a id="phone" href="tel:+4712345678">Call</a>',
	'<a id="mail" href="mailto:ada@example.com?subject=Hi">Write</a>',
	'<a id="here" href="/settings">Settings</a>',
	'<p id="text">Hello</p>',
].join("");

async function openMail() {
	const { container } = render(<EmailFrame html={MAIL} allowRemote={false} look={{ designed: false, dark: false, forceDark: false }} title="Mail" />);
	const frame = container.querySelector("iframe")!;
	function stopped(selector: string, type: "click" | "auxclick" = "click"): boolean {
		const view = frame.contentWindow as unknown as typeof window;
		view.open = () => null;
		const event = new view.MouseEvent(type, { bubbles: true, cancelable: true, button: type === "click" ? 0 : 1 });
		frame.contentDocument!.querySelector(selector)!.dispatchEvent(event);
		return event.defaultPrevented;
	}
	await waitFor(() => expect(stopped("#here")).toBe(true));
	return stopped;
}

const opened = (shell: ReturnType<typeof installShell>) => shell.calls.filter((call) => call.method === "openOutside").map((call) => call.options);

beforeEach(() => useComposeStore.setState({ open: false }));
afterEach(() => {
	cleanup();
	delete window.Capacitor;
});

describe("a link in a mail, in the browser", () => {
	test("a web link is left to the browser", async () => {
		const stopped = await openMail();
		expect(stopped("#web b")).toBe(false);
		expect(stopped("#web", "auxclick")).toBe(false);
	});

	test("an address starts a draft in Raven", async () => {
		const stopped = await openMail();
		expect(stopped("#mail")).toBe(true);
		expect(useComposeStore.getState()).toMatchObject({ open: true, draft: { to: "ada@example.com", subject: "Hi" } });
	});
});

describe("a link in a mail, in the Android app", () => {
	test("a web link and a phone number go to the phone", async () => {
		const shell = installShell();
		const stopped = await openMail();
		expect(stopped("#web b")).toBe(true);
		expect(stopped("#phone")).toBe(true);
		expect(opened(shell)).toEqual([{ url: "https://example.com/a?b=1" }, { url: "tel:+4712345678" }]);
	});

	test("an address still starts a draft in Raven", async () => {
		const shell = installShell();
		const stopped = await openMail();
		expect(stopped("#mail")).toBe(true);
		expect(useComposeStore.getState()).toMatchObject({ open: true, draft: { to: "ada@example.com", subject: "Hi" } });
		expect(opened(shell)).toEqual([]);
	});

	test("only a tap opens a link, and the text around it opens nothing", async () => {
		const shell = installShell();
		const stopped = await openMail();
		expect(stopped("#web", "auxclick")).toBe(true);
		expect(stopped("#here")).toBe(true);
		expect(stopped("#text")).toBe(false);
		expect(opened(shell)).toEqual([]);
	});
});
