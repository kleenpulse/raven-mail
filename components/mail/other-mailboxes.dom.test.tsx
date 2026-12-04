import { jsonResponse, router } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";
import type { MailSummary } from "@/lib/mail/types";

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;

const { render, screen, cleanup, act, fireEvent, waitFor } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { AccountsProvider, AccountScope } = await import("@/components/providers/account-provider");
const { DesktopOpen } = await import("@/components/shell/desktop-open");
const { OtherMailboxes } = await import("./other-mailboxes");
const { NewMailBanner } = await import("./new-mail-banner");
const { unbindAccount } = await import("@/lib/account-bind");
const { getPick, setPick } = await import("@/lib/account-pick");
const { ACCOUNT_HEADER } = await import("@/lib/account-request");
const { forgetOtherMail, stopWatching, useOtherMail } = await import("@/lib/mail/other-mail");
const { resetWebNotify } = await import("@/lib/notify/web");
const { resetPrefs, setPref } = await import("@/lib/prefs/store");
const { qk } = await import("@/lib/query-keys");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const row = (uid: number, from = "Ada", subject = "Lunch?", seen = false): MailSummary => ({
	uid: String(uid),
	folder: "INBOX",
	subject,
	from: { name: from, address: `${from.toLowerCase()}@example.test` },
	to: [],
	preview: "",
	date: new Date(2026, 11, 4).toISOString(),
	flags: { seen, flagged: false, answered: false, draft: false },
	hasAttachments: false,
});

const realFetch = globalThis.fetch;
let inbox: Record<string, MailSummary[]> = {};
let unread: Record<string, number> = {};
let gone = new Set<string>();
let asked: string[] = [];
let client = new QueryClient();
let openLink: (path: string) => void = () => {};
const notify = mock<(items: unknown, mailbox?: unknown) => void>(() => {});

beforeEach(() => {
	inbox = { [home.key]: [row(500, "Old", "Seen", true)], [work.key]: [row(900, "Old", "Seen", true)] };
	unread = {};
	gone = new Set();
	asked = [];
	notify.mockClear();
	router.push.mockClear();
	router.refresh.mockClear();
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		const account = new Headers(init.headers).get(ACCOUNT_HEADER) ?? "";
		const path = String(url).split("?")[0]!;
		asked.push(`${account} ${path}`);
		if (gone.has(account)) return jsonResponse({ ok: false, error: "Not signed in.", code: "unauthorized" }, 401);
		if (path === "/api/mail/messages") return jsonResponse({ ok: true, data: { messages: inbox[account] ?? [], count: inbox[account]?.length ?? 0 } });
		if (path === "/api/mail/folders") return jsonResponse({ ok: true, data: [{ path: "INBOX", name: "Inbox", delimiter: "/", unread: unread[account] ?? 0, total: 50 }] });
		if (path === "/api/rules") return jsonResponse({ ok: true, data: { rules: [], engine: null } });
		return jsonResponse({ ok: true, data: [] });
	}) as unknown as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = realFetch;
	delete window.ravenDesktop;
	setPick(null);
	unbindAccount();
	forgetOtherMail();
	sessionStorage.clear();
});

function mount(accounts: Account[] = [home, work]) {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<NuqsTestingAdapter hasMemory>
				<AccountsProvider accounts={accounts} initial={home.key}>
					<AccountScope>
						<NewMailBanner />
						<DesktopOpen />
					</AccountScope>
					<OtherMailboxes />
				</AccountsProvider>
			</NuqsTestingAdapter>
		</QueryClientProvider>,
	);
}

const watched = (account: Account) => waitFor(() => expect(client.getQueryData(qk.inboxWatch(account.email))).toBeDefined());

async function deliver(account: Account, message: MailSummary) {
	await watched(account);
	inbox[account.key] = [message, ...(inbox[account.key] ?? [])];
	await act(() => client.invalidateQueries({ queryKey: qk.inboxWatch(account.email) }));
}

function desktop() {
	window.ravenDesktop = {
		notifyNewMail: notify,
		onOpen: (callback: (path: string) => void) => {
			openLink = callback;
			return () => undefined;
		},
	} as unknown as NonNullable<typeof window.ravenDesktop>;
	return spyOn(document, "hasFocus").mockReturnValue(false);
}

describe("mailboxes that are not on screen", () => {
	test("each one is watched under its own name, and its unread count is kept", async () => {
		unread = { [home.key]: 2, [work.key]: 4 };
		mount();
		await waitFor(() => expect(useOtherMail.getState().unread).toEqual({ [work.key]: 4 }));
		expect(asked).toContain(`${work.key} /api/mail/messages`);
		expect(asked).toContain(`${home.key} /api/mail/messages`);
		expect(asked.filter((a) => a.startsWith(" "))).toEqual([]);
	});

	test("with one mailbox signed in, nothing else is watched", async () => {
		mount([home]);
		await watched(home);
		expect(asked.every((a) => a.startsWith(`${home.key} `))).toBe(true);
	});

	test("a mailbox that is being signed out is left alone", async () => {
		stopWatching(work.key);
		mount();
		await watched(home);
		expect(asked.some((a) => a.startsWith(`${work.key} `))).toBe(false);
		expect(useOtherMail.getState().leaving).toEqual([work.key]);
	});

	test("once a mailbox is off the list, it is no longer held back", async () => {
		stopWatching("k-gone");
		mount();
		await waitFor(() => expect(useOtherMail.getState().leaving).toEqual([]));
	});

	test("new mail there shows a banner that names the mailbox", async () => {
		mount();
		await deliver(work, row(901));
		expect(await screen.findByText("Lunch?")).toBeTruthy();
		expect(screen.getByText(`· ${work.email}`)).toBeTruthy();
		expect(screen.getByRole("status").textContent).toBe(`New message in ${work.email} from Ada: Lunch?`);
		expect(useOtherMail.getState().fresh).toEqual({ [work.key]: 1 });
	});

	test("mail that was already there when the watch began is not news", async () => {
		inbox[work.key] = [row(905), row(900, "Old", "Seen", true)];
		mount();
		await watched(work);
		await act(() => client.invalidateQueries({ queryKey: qk.inboxWatch(work.email) }));
		expect(screen.queryByText("Lunch?")).toBeNull();
		expect(useOtherMail.getState().fresh).toEqual({});
	});

	test("clicking the banner switches to that mailbox and then opens the message", async () => {
		mount();
		await deliver(work, row(901));
		fireEvent.click((await screen.findByText("Lunch?")).closest("button")!);
		expect(getPick()).toBe(work.key);
		await waitFor(() => expect(router.push.mock.calls).toEqual([["/mail?uid=901"]]));
		expect(useOtherMail.getState().fresh).toEqual({});
		await waitFor(() => expect(Object.keys(useOtherMail.getState().unread)).toEqual([home.key]));
	});

	test("new mail in the open mailbox keeps its plain banner", async () => {
		mount();
		await deliver(home, row(501, "Grace", "Notes"));
		expect(await screen.findByText("Notes")).toBeTruthy();
		expect(screen.queryByText(/^· /)).toBeNull();
		fireEvent.click(screen.getByText("Notes").closest("button")!);
		expect(getPick()).toBe(home.key);
		expect(router.push.mock.calls).toEqual([["/mail?uid=501"]]);
	});

	test("a watched mailbox that was signed out elsewhere asks for the new list, and the page stays", async () => {
		const replace = spyOn(window.location, "replace").mockImplementation(() => {});
		try {
			gone.add(work.key);
			mount();
			await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
			expect(replace).not.toHaveBeenCalled();
		} finally {
			replace.mockRestore();
		}
	});

	test("the open mailbox signed out elsewhere still goes to the sign-in page", async () => {
		const replace = spyOn(window.location, "replace").mockImplementation(() => {});
		try {
			gone.add(home.key);
			mount();
			await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
		} finally {
			replace.mockRestore();
		}
	});
});

describe("desktop notices with several mailboxes", () => {
	test("mail in another mailbox is handed over with that mailbox", async () => {
		const focus = desktop();
		try {
			mount();
			await deliver(work, row(901));
			await waitFor(() => expect(notify.mock.calls).toEqual([[[{ uid: "901", from: "Ada", subject: "Lunch?" }], { account: work.key, label: work.email }]]));
		} finally {
			focus.mockRestore();
		}
	});

	test("mail in the open mailbox names it too", async () => {
		const focus = desktop();
		try {
			mount();
			await deliver(home, row(501, "Grace", "Notes"));
			await waitFor(() => expect(notify.mock.calls).toEqual([[[{ uid: "501", from: "Grace", subject: "Notes" }], { account: home.key, label: home.email }]]));
		} finally {
			focus.mockRestore();
		}
	});

	test("with one mailbox there is nothing to name", async () => {
		const focus = desktop();
		try {
			mount([home]);
			await deliver(home, row(501, "Grace", "Notes"));
			await waitFor(() => expect(notify.mock.calls).toEqual([[[{ uid: "501", from: "Grace", subject: "Notes" }], undefined]]));
		} finally {
			focus.mockRestore();
		}
	});

	test("while Raven has focus, the banner is enough", async () => {
		const focus = desktop();
		focus.mockReturnValue(true);
		try {
			mount();
			await deliver(work, row(901));
			expect(await screen.findByText("Lunch?")).toBeTruthy();
			expect(notify).not.toHaveBeenCalled();
		} finally {
			focus.mockRestore();
		}
	});

	test("a clicked notice for another mailbox switches there, then opens its message", async () => {
		const focus = desktop();
		try {
			mount();
			await watched(home);
			act(() => openLink(`/mail?folder=INBOX&uid=901&acct=${work.key}`));
			expect(getPick()).toBe(work.key);
			await waitFor(() => expect(router.push.mock.calls).toEqual([["/mail?folder=INBOX&uid=901"]]));
		} finally {
			focus.mockRestore();
		}
	});

	test("a clicked notice with no mailbox opens in the one on screen", async () => {
		const focus = desktop();
		try {
			mount();
			await watched(home);
			act(() => openLink("/mail?folder=INBOX&uid=501"));
			expect(getPick()).toBe(home.key);
			expect(router.push.mock.calls).toEqual([["/mail?folder=INBOX&uid=501"]]);
		} finally {
			focus.mockRestore();
		}
	});

	test("a clicked notice for a mailbox that is gone opens nothing", async () => {
		const focus = desktop();
		try {
			mount();
			await watched(home);
			act(() => openLink("/mail?folder=INBOX&uid=901&acct=k-gone"));
			expect(getPick()).toBe(home.key);
			expect(router.push.mock.calls).toEqual([]);
		} finally {
			focus.mockRestore();
		}
	});
});

describe("system notices on the web", () => {
	type Shown = { title: string; options: NotificationOptions; click: () => void };
	let shown: Shown[] = [];

	class FakeNotification {
		static permission: NotificationPermission = "granted";
		onclick: (() => void) | null = null;
		close() {}
		constructor(title: string, options: NotificationOptions = {}) {
			shown.push({ title, options, click: () => this.onclick?.() });
		}
	}

	const g = globalThis as Record<string, unknown>;
	let focus: ReturnType<typeof spyOn>;
	const quiet = () => act(async () => await new Promise((r) => setTimeout(r, 300)));
	const inBackground = (account: Account) =>
		client.getQueryCache().find({ queryKey: qk.inboxWatch(account.email) })?.observers[0]?.options.refetchIntervalInBackground;

	beforeEach(() => {
		shown = [];
		FakeNotification.permission = "granted";
		g.Notification = FakeNotification;
		resetWebNotify();
		focus = spyOn(document, "hasFocus").mockReturnValue(false);
	});

	afterEach(() => {
		cleanup();
		focus.mockRestore();
		delete g.Notification;
		resetWebNotify();
		resetPrefs();
	});

	test("mail in another mailbox raises one that names it, and a click opens it there", async () => {
		const front = spyOn(window, "focus").mockImplementation(() => {});
		try {
			mount();
			await deliver(work, row(901));
			await waitFor(() => expect(shown).toHaveLength(1));
			expect(shown[0]!.title).toBe("Ada");
			expect(shown[0]!.options.body).toBe(["Lunch?", work.email].join(String.fromCharCode(10)));
			expect(shown[0]!.options.tag).toBe(`raven:${work.key}:901`);
			act(() => shown[0]!.click());
			expect(front).toHaveBeenCalledTimes(1);
			expect(getPick()).toBe(work.key);
			await waitFor(() => expect(router.push.mock.calls).toEqual([["/mail?uid=901"]]));
		} finally {
			front.mockRestore();
		}
	});

	test("mail in the open mailbox raises one too, and a click opens it in place", async () => {
		const front = spyOn(window, "focus").mockImplementation(() => {});
		try {
			mount();
			await deliver(home, row(501, "Grace", "Notes"));
			await waitFor(() => expect(shown).toHaveLength(1));
			expect(shown[0]!.options.body).toBe(["Notes", home.email].join(String.fromCharCode(10)));
			act(() => shown[0]!.click());
			expect(getPick()).toBe(home.key);
			expect(router.push.mock.calls).toEqual([["/mail?uid=501"]]);
		} finally {
			front.mockRestore();
		}
	});

	test("with one mailbox there is no mailbox line", async () => {
		mount([home]);
		await deliver(home, row(501, "Grace", "Notes"));
		await waitFor(() => expect(shown).toHaveLength(1));
		expect(shown[0]!.options.body).toBe("Notes");
	});

	test("while this tab has the focus, the banner is enough", async () => {
		focus.mockReturnValue(true);
		mount();
		await deliver(work, row(901));
		expect(await screen.findByText("Lunch?")).toBeTruthy();
		await quiet();
		expect(shown).toEqual([]);
	});

	test("nothing without the browser's yes, or with the setting off", async () => {
		FakeNotification.permission = "default";
		resetWebNotify();
		mount();
		await deliver(work, row(901));
		expect(await screen.findByText("Lunch?")).toBeTruthy();
		await quiet();
		expect(shown).toEqual([]);

		FakeNotification.permission = "granted";
		act(() => {
			resetWebNotify();
			setPref("notify.system", false);
		});
		await deliver(work, row(902, "Grace", "Notes"));
		expect(await screen.findByText("Notes")).toBeTruthy();
		await quiet();
		expect(shown).toEqual([]);
	});

	test("the watch keeps going in a hidden tab only while notices are on", async () => {
		mount();
		await watched(work);
		await watched(home);
		expect(inBackground(home)).toBe(true);
		expect(inBackground(work)).toBe(true);

		act(() => setPref("notify.system", false));
		await waitFor(() => expect(inBackground(home)).toBe(false));
		expect(inBackground(work)).toBe(false);

		act(() => {
			setPref("notify.system", true);
			FakeNotification.permission = "default";
			resetWebNotify();
		});
		await waitFor(() => expect(inBackground(work)).toBe(false));
		expect(inBackground(home)).toBe(false);
	});
});
