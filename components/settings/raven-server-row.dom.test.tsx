import "@/test/dom";
import { afterEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";

let waiting: Promise<void> = Promise.resolve();
const undoSend = path.resolve(import.meta.dir, "../../hooks/use-undo-send.ts");
const realUndoSend = await import(undoSend);
mock.module(undoSend, () => ({ ...realUndoSend, sendWaitingNow: () => waiting }));

const { render, cleanup, screen, fireEvent, waitFor, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { SectionBody } = await import("./sections");
const { resetAndroidState } = await import("@/lib/android/state");
const { getPref, resetPrefs } = await import("@/lib/prefs/store");
const { installShell } = await import("@/test/helpers/phone");

const account = { key: "k", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

function open(section: "about" | "notifications", bridge: number) {
	const shell = installShell((method) => (method === "info" ? { bridge, version: "1.0", notices: "granted" } : undefined));
	render(
		<QueryClientProvider client={new QueryClient()}>
			<AccountProvider account={account}>
				<SectionBody section={section} />
			</AccountProvider>
		</QueryClientProvider>,
	);
	return shell;
}

afterEach(() => {
	cleanup();
	delete window.Capacitor;
	resetAndroidState();
	resetPrefs();
	waiting = Promise.resolve();
});

describe("settings that only the Android app has", () => {
	test("Change server names the server and opens the phone's own dialog, with no address in the call", async () => {
		const shell = open("about", 2);
		const button = await screen.findByRole("button", { name: "Change server" });
		expect(document.getElementById("setting-raven-server")!.textContent).toContain(window.location.host);
		fireEvent.click(button);
		await waitFor(() => expect(shell.calls.at(-1)).toEqual({ method: "changeServer", options: undefined }));
	});

	test("a mail that waits for Undo goes out before the dialog opens", async () => {
		let sent = () => {};
		waiting = new Promise((resolve) => (sent = resolve));
		const shell = open("about", 2);
		const button = await screen.findByRole("button", { name: "Change server" });
		fireEvent.click(button);
		await settle();
		expect(shell.calls.map((call) => call.method)).not.toContain("changeServer");
		expect((button as HTMLButtonElement).disabled).toBe(true);
		sent();
		await waitFor(() => expect(shell.calls.map((call) => call.method)).toContain("changeServer"));
	});

	test("the lock screen switch is off until the user turns it on", async () => {
		open("notifications", 2);
		const toggle = await screen.findByRole("switch", { name: "Hide on Lock Screen" });
		expect(toggle.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(toggle);
		await waitFor(() => expect(getPref("notify.hideOnLock")).toBe(true));
	});

	test("an app from before these settings shows neither", async () => {
		open("about", 1);
		await settle();
		expect(document.getElementById("setting-source")).not.toBeNull();
		expect(document.getElementById("setting-raven-server")).toBeNull();
		cleanup();
		open("notifications", 1);
		await settle();
		expect(document.getElementById("setting-system-notifications")).not.toBeNull();
		expect(document.getElementById("setting-hide-on-lock")).toBeNull();
	});
});
