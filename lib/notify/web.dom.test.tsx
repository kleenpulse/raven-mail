import "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

const { setSwitcher } = await import("@/lib/account-pick");
const { newMailNotice } = await import("@/desktop/bridge");
const { answerFocusAsks, askWebNotify, closeWebNotices, noticePath, noticeText, resetWebNotify, seenElsewhere, showWebNotice, subscribeWebNotify, webNotifyState } = await import("./web");

type Shown = { title: string; options: NotificationOptions; notice: FakeNotification };

let shown: Shown[] = [];
let answer: NotificationPermission = "granted";
let refuse = false;

class FakeNotification {
	static permission: NotificationPermission = "default";
	static requestPermission = mock(async () => {
		FakeNotification.permission = answer;
		return answer;
	});
	onclick: (() => void) | null = null;
	close = mock(() => {});
	constructor(title: string, options: NotificationOptions = {}) {
		if (refuse) throw new TypeError("Illegal constructor");
		shown.push({ title, options, notice: this });
	}
}

const g = globalThis as Record<string, unknown>;
const item = (uid: string, from = "Ada", subject = "Lunch?") => ({ uid, from, subject });
const work = { account: "a914AqywLh1lHeV4gfVZQ0", label: "me@work.example" };

beforeEach(() => {
	shown = [];
	answer = "granted";
	refuse = false;
	FakeNotification.permission = "default";
	FakeNotification.requestPermission.mockClear();
	g.Notification = FakeNotification;
	resetWebNotify();
});

afterEach(() => {
	delete g.Notification;
	setSwitcher(null);
	mock.restore();
});

describe("what the browser allows", () => {
	test("a browser without notifications is unsupported", () => {
		delete g.Notification;
		expect(webNotifyState()).toBe("unsupported");
	});

	test("otherwise it is the browser's own answer", () => {
		expect(webNotifyState()).toBe("default");
		FakeNotification.permission = "denied";
		expect(webNotifyState()).toBe("denied");
		FakeNotification.permission = "granted";
		expect(webNotifyState()).toBe("granted");
	});
});

describe("asking", () => {
	test("a yes is told to listeners and proved with a first notification", async () => {
		const heard = mock(() => {});
		const stop = subscribeWebNotify(heard);
		expect(await askWebNotify()).toBe("granted");
		expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
		expect(heard).toHaveBeenCalled();
		expect(shown.map((s) => s.title)).toEqual(["Notifications are on"]);
		expect(shown[0]!.options.tag).toBe("raven:hello");
		stop();
	});

	test("a no shows nothing", async () => {
		answer = "denied";
		expect(await askWebNotify()).toBe("denied");
		expect(shown).toEqual([]);
	});

	test("the browser is not asked twice", async () => {
		FakeNotification.permission = "denied";
		expect(await askWebNotify()).toBe("denied");
		FakeNotification.permission = "granted";
		expect(await askWebNotify()).toBe("granted");
		expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
	});

	test("a browser that allows it but cannot show one from a page becomes unsupported", async () => {
		refuse = true;
		const heard = mock(() => {});
		const stop = subscribeWebNotify(heard);
		expect(await askWebNotify()).toBe("unsupported");
		expect(webNotifyState()).toBe("unsupported");
		expect(heard).toHaveBeenCalled();
		stop();
	});
});

describe("the words", () => {
	test("match the desktop app's notification", () => {
		const cases = [[item("9")], [item("9", "", "")], [item("3", "Ada"), item("2", "Ada"), item("1", "Grace")], [item("4", "A"), item("3", "B"), item("2", "C"), item("1", "D")]];
		for (const items of cases) {
			expect(noticeText(items)).toEqual(newMailNotice(items));
			expect(noticeText(items, work.label)).toEqual(newMailNotice(items, work));
		}
	});

	test("one message opens it, several open the Inbox", () => {
		expect(noticePath([item("9")])).toBe("/mail?uid=9");
		expect(noticePath([item("9"), item("8")])).toBe("/mail");
	});
});

describe("showing new mail", () => {
	beforeEach(() => {
		FakeNotification.permission = "granted";
	});

	test("nothing without the browser's yes", async () => {
		FakeNotification.permission = "default";
		expect(await showWebNotice([item("9")], work, true)).toBe(false);
		expect(shown).toEqual([]);
	});

	test("names the mailbox only when asked to", async () => {
		expect(await showWebNotice([item("9")], work, false)).toBe(true);
		expect(await showWebNotice([item("9")], work, true)).toBe(true);
		expect(shown.map((s) => [s.title, s.options.body])).toEqual([
			["Ada", "Lunch?"],
			["Ada", "Lunch?\nme@work.example"],
		]);
	});

	test("the tag is the mailbox and its newest message, so two tabs show one", async () => {
		await showWebNotice([item("9"), item("8")], work, true);
		expect(shown[0]!.options.tag).toBe(`raven:${work.account}:9`);
	});

	test("a click brings the tab forward and opens the message in its mailbox", async () => {
		const switcher = mock<(account: string, then?: string) => void>(() => {});
		setSwitcher(switcher);
		const focus = spyOn(window, "focus").mockImplementation(() => {});
		await showWebNotice([item("9")], work, true);
		shown[0]!.notice.onclick?.();
		expect(focus).toHaveBeenCalledTimes(1);
		expect(shown[0]!.notice.close).toHaveBeenCalledTimes(1);
		expect(switcher).toHaveBeenCalledWith(work.account, "/mail?uid=9");
	});

	test("reading the messages closes the notification", async () => {
		await showWebNotice([item("9"), item("8")], work, true);
		closeWebNotices(work.account, ["9"]);
		expect(shown[0]!.notice.close).not.toHaveBeenCalled();
		closeWebNotices("b914AqywLh1lHeV4gfVZQ0", ["8"]);
		expect(shown[0]!.notice.close).not.toHaveBeenCalled();
		closeWebNotices(work.account, ["8"]);
		expect(shown[0]!.notice.close).toHaveBeenCalledTimes(1);
	});

	test("a browser that throws is marked unsupported", async () => {
		refuse = true;
		expect(await showWebNotice([item("9")], work, true)).toBe(false);
		expect(webNotifyState()).toBe("unsupported");
	});
});

describe("another Raven tab in use", () => {
	test("nobody answers when no tab has the focus", async () => {
		spyOn(document, "hasFocus").mockReturnValue(false);
		const stop = answerFocusAsks();
		expect(await seenElsewhere(60)).toBe(false);
		stop();
	});

	test("a tab with the focus answers, and the notification is not shown", async () => {
		FakeNotification.permission = "granted";
		spyOn(document, "hasFocus").mockReturnValue(true);
		const stop = answerFocusAsks();
		expect(await seenElsewhere(1000)).toBe(true);
		expect(await showWebNotice([item("9")], work, true)).toBe(false);
		expect(shown).toEqual([]);
		stop();
	});

	test("a closed tab no longer answers", async () => {
		spyOn(document, "hasFocus").mockReturnValue(true);
		answerFocusAsks()();
		expect(await seenElsewhere(60)).toBe(false);
	});
});
