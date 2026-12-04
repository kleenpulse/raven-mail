import "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

const { render, cleanup, act, screen, fireEvent, waitFor } = await import("@testing-library/react");
const { WebNotificationsRow } = await import("./system-notifications-row");
const { resetWebNotify } = await import("@/lib/notify/web");
const { getPref, resetPrefs, setPref } = await import("@/lib/prefs/store");

let shown: string[] = [];
let answer: NotificationPermission = "granted";
let refuse = false;
let settle: (() => void) | null = null;

class FakeNotification {
	static permission: NotificationPermission = "default";
	static requestPermission = mock(
		() =>
			new Promise<NotificationPermission>((resolve) => {
				settle = () => {
					FakeNotification.permission = answer;
					resolve(answer);
				};
			}),
	);
	onclick: (() => void) | null = null;
	close() {}
	constructor(title: string) {
		if (refuse) throw new TypeError("Illegal constructor");
		shown.push(title);
	}
}

const g = globalThis as Record<string, unknown>;

beforeEach(() => {
	shown = [];
	answer = "granted";
	refuse = false;
	settle = null;
	FakeNotification.permission = "default";
	FakeNotification.requestPermission.mockClear();
	g.Notification = FakeNotification;
	resetWebNotify();
	resetPrefs();
});

afterEach(() => {
	cleanup();
	delete g.Notification;
	resetPrefs();
});

const toggle = () => screen.getByRole("switch", { name: "Desktop Notifications" });
const on = () => toggle().getAttribute("aria-checked") === "true";
const note = () => screen.getByRole("status").textContent;
const decide = () => act(async () => settle?.());

describe("Desktop Notifications on the web", () => {
	test("it is off until the browser says yes, and turning it on asks", async () => {
		render(<WebNotificationsRow />);
		expect(on()).toBe(false);
		expect(note()).toBe("");

		fireEvent.click(toggle());
		await waitFor(() => expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1));
		expect(toggle().hasAttribute("data-disabled")).toBe(true);
		expect(on()).toBe(false);

		await decide();
		await waitFor(() => expect(on()).toBe(true));
		expect(toggle().hasAttribute("data-disabled")).toBe(false);
		expect(shown).toEqual(["Notifications are on"]);
		expect(getPref("notify.system")).toBe(true);
	});

	test("a no at the browser's question leaves it off and says why", async () => {
		answer = "denied";
		render(<WebNotificationsRow />);
		fireEvent.click(toggle());
		await waitFor(() => expect(settle).not.toBeNull());
		await decide();
		await waitFor(() => expect(note()).toContain("blocks notifications from Raven"));
		expect(on()).toBe(false);
		expect(toggle().hasAttribute("data-disabled")).toBe(true);
		expect(shown).toEqual([]);
	});

	test("turning it off needs no question and is kept", async () => {
		FakeNotification.permission = "granted";
		render(<WebNotificationsRow />);
		expect(on()).toBe(true);
		fireEvent.click(toggle());
		await waitFor(() => expect(on()).toBe(false));
		expect(getPref("notify.system")).toBe(false);
		expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
	});

	test("turned off before, a yes turns it back on without asking the browser again", async () => {
		FakeNotification.permission = "granted";
		setPref("notify.system", false);
		render(<WebNotificationsRow />);
		expect(on()).toBe(false);
		fireEvent.click(toggle());
		await waitFor(() => expect(on()).toBe(true));
		expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
		expect(shown).toEqual(["Notifications are on"]);
	});

	test("a browser without notifications gets a locked switch and the reason", () => {
		delete g.Notification;
		resetWebNotify();
		render(<WebNotificationsRow />);
		expect(on()).toBe(false);
		expect(toggle().hasAttribute("data-disabled")).toBe(true);
		expect(note()).toContain("can't show notifications");
	});

	test("a browser that says yes but cannot show one ends up locked too", async () => {
		refuse = true;
		render(<WebNotificationsRow />);
		fireEvent.click(toggle());
		await waitFor(() => expect(settle).not.toBeNull());
		await decide();
		await waitFor(() => expect(note()).toContain("can't show notifications"));
		expect(on()).toBe(false);
	});
});
