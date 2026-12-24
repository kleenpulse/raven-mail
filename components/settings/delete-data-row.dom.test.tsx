import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";
import type { SavedCounts } from "@/lib/saved-data/types";
import type { BoardDoc } from "@/lib/overview-board/types";

type Toast = { kind: string; title: string; description?: string };
const toasts: Toast[] = [];
const say =
	(kind: string) =>
	(title: string, options: { description?: string } = {}) =>
		toasts.push({ kind, title, description: options.description });
mock.module("sonner", () => ({
	toast: Object.assign(say("plain"), { success: say("success"), error: say("error"), warning: say("warning"), message: say("message"), dismiss: () => undefined }),
}));

let signedOut: string[] = [];
let signOutFails = false;
const realAuth = await import("@/lib/actions/auth");
mock.module("@/lib/actions/auth", () => ({
	...realAuth,
	logoutAction: () => {
		if (signOutFails) return Promise.reject(new Error("offline"));
		signedOut.push("all");
		return new Promise(() => {});
	},
	signOutAccountAction: async (account: string) => {
		if (signOutFails) throw new Error("offline");
		signedOut.push(account);
	},
}));
let undoable = false;
const order: string[] = [];
const realUndo = await import("@/hooks/use-undo-send");
mock.module("@/hooks/use-undo-send", () => ({ ...realUndo, mailWaitsForUndo: () => undoable, sendWaitingNow: async () => void order.push("send") }));
mock.module("idb-keyval", () => ({ get: async () => undefined, set: async () => undefined, del: async () => undefined, createStore: () => ({}) }));

const { render, screen, cleanup, fireEvent, waitFor, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { AccountsProvider, AccountScope } = await import("@/components/providers/account-provider");
const { DeleteDataRow } = await import("./delete-data-row");
const { forgetBoardState, initBoardState } = await import("@/lib/overview-board/state");
const { boardStorageKey } = await import("@/lib/overview-board/sync");
const { forgetTourState, initTourState, writeTour } = await import("@/lib/tour/state");
const { accountStorageKey, unbindAccount } = await import("@/lib/account-bind");
const { setPick } = await import("@/lib/account-pick");
const { forgetOtherMail } = await import("@/lib/mail/other-mail");
const { TOUR_STORAGE_KEY } = await import("@/lib/tour/sync");
const { qk } = await import("@/lib/query-keys");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };
const COUNTS: SavedCounts = { rules: 2, blocked: 1, reminders: 0, connections: 1, activity: 1234, scheduled: 2 };
const BOARD: BoardDoc = { lg: { items: null, updatedAt: "2026-12-01T00:00:00.000Z" } };

type Call = { method: string; url: string; account: string | null };
let calls: Call[] = [];
let counts: () => Response;
let remove: () => Response | Promise<Response>;
const realFetch = globalThis.fetch;

const saved = () => [boardStorageKey(home.key), accountStorageKey(TOUR_STORAGE_KEY, home.key)].map((key) => localStorage.getItem(key) !== null);
const writesAfterDelete = () => calls.slice(calls.findIndex((c) => c.method === "DELETE")).filter((c) => c.method === "PUT");

beforeEach(() => {
	toasts.length = 0;
	order.length = 0;
	undoable = false;
	signedOut = [];
	signOutFails = false;
	calls = [];
	counts = () => jsonResponse({ ok: true, data: COUNTS });
	remove = () => jsonResponse({ ok: true, data: { midSend: 0 } });
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const method = init?.method ?? "GET";
		calls.push({ method, url, account: new Headers(init?.headers).get("x-raven-account") });
		if (method === "DELETE") order.push("delete");
		if (url === "/api/account/data") return method === "DELETE" ? remove() : counts();
		if (url === "/api/overview/board" || url === "/api/tour") return jsonResponse({ ok: true, data: null, db: true });
		return jsonResponse({ ok: true, data: null });
	}) as typeof fetch;
});

afterEach(() => {
	cleanup();
	delete process.env.RAVEN_DESKTOP_BUILD;
	forgetBoardState(home.key);
	forgetTourState(home.key);
	setPick(null);
	unbindAccount();
	forgetOtherMail();
	globalThis.fetch = realFetch;
	localStorage.clear();
	sessionStorage.clear();
});

function mount(accounts: Account[] = [home], client = new QueryClient()) {
	render(
		<QueryClientProvider client={client}>
			<NuqsTestingAdapter hasMemory>
				<AccountsProvider accounts={accounts} initial={home.key}>
					<AccountScope>
						<DeleteDataRow />
					</AccountScope>
				</AccountsProvider>
			</NuqsTestingAdapter>
		</QueryClientProvider>,
	);
	return client;
}

async function openDialog() {
	fireEvent.click(screen.getByRole("button", { name: /^Delete…/ }));
	return screen.findByRole("dialog");
}

const confirm = async () => {
	const button = await screen.findByRole("button", { name: "Delete and sign out" });
	await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
	fireEvent.click(button);
};

async function writersOn() {
	localStorage.setItem(boardStorageKey(home.key), JSON.stringify(BOARD));
	await act(async () => {
		initBoardState(home.key);
		initTourState(home.key);
		writeTour({ completed: true });
	});
	await waitFor(() => expect(calls.some((c) => c.url === "/api/overview/board")).toBe(true));
	expect(saved()).toEqual([true, true]);
}

describe("Delete Saved Data", () => {
	test("the dialog names the mailbox, lists what goes and how much scheduled mail is cancelled, and deletes nothing yet", async () => {
		mount([home, work]);
		const dialog = await openDialog();
		await waitFor(() => expect(dialog.textContent).toContain("2 rules, with their history"));
		expect(dialog.textContent).toContain(home.email);
		expect(dialog.textContent).not.toContain(work.email);
		expect(dialog.textContent).toContain("1 blocked sender");
		expect(dialog.textContent).not.toContain("reminder");
		expect(dialog.textContent).toContain("1,234 lines in the activity list");
		expect(dialog.textContent).toContain("2 scheduled messages will be cancelled. They will not be sent.");
		expect(calls).toEqual([{ method: "GET", url: "/api/account/data", account: home.key }]);
	});

	test("the only mailbox: data and device copies go, nothing is written back, and no notice says that mail is waiting", async () => {
		await writersOn();
		const client = new QueryClient();
		client.setQueryData(qk.scheduled(home.email), [{ id: "1" }, { id: "2" }]);
		mount([home], client);
		await openDialog();
		calls = [];
		await confirm();
		await waitFor(() => expect(signedOut).toEqual(["all"]));
		expect(calls.filter((c) => c.method === "DELETE")).toEqual([{ method: "DELETE", url: "/api/account/data", account: home.key }]);
		expect(saved()).toEqual([false, false]);
		await act(async () => {
			window.dispatchEvent(new Event("focus"));
			window.dispatchEvent(new Event("online"));
		});
		expect(writesAfterDelete()).toEqual([]);
		expect(toasts).toEqual([{ kind: "success", title: `Saved data deleted for ${home.email}`, description: undefined }]);
	});

	test("one of several mailboxes: only that one is signed out", async () => {
		const client = new QueryClient();
		client.setQueryData(qk.scheduled(home.email), [{ id: "1" }]);
		mount([home, work], client);
		await openDialog();
		await confirm();
		await waitFor(() => expect(signedOut).toEqual([home.key]));
		await waitFor(() => expect(toasts.map((t) => t.title)).toEqual([`Saved data deleted for ${home.email}`, `Signed out of ${home.email}`]));
		expect(toasts.map((t) => t.description)).toEqual([undefined, undefined]);
	});

	test("on the web the dialog speaks of backups and other devices, not of copies on this computer", async () => {
		mount();
		const dialog = await openDialog();
		await waitFor(() => expect(dialog.textContent).toContain("Backups of the database can keep an old copy for a while."));
		expect(dialog.textContent).toContain("Another device that uses this mailbox");
		expect(dialog.textContent).not.toContain("db.backups");
	});

	test("in the desktop app the dialog names the older copies on this computer, and no other device", async () => {
		process.env.RAVEN_DESKTOP_BUILD = "1";
		mount();
		const dialog = await openDialog();
		await waitFor(() => expect(dialog.textContent).toContain("up to 3 older copies of its database on this computer, in the folder db.backups"));
		expect(dialog.textContent).not.toContain("for a while");
		expect(dialog.textContent).not.toContain("Another device");
	});

	test("with several mailboxes the dialog says that a mail in its Undo time goes first, and it does", async () => {
		undoable = true;
		mount([home, work]);
		const dialog = await openDialog();
		await waitFor(() => expect(dialog.textContent).toContain("A message that you can still undo will be sent first."));
		await confirm();
		await waitFor(() => expect(signedOut).toEqual([home.key]));
		expect(order.slice(0, 2)).toEqual(["send", "delete"]);
	});

	test("with one mailbox a mail in its Undo time is neither announced nor sent", async () => {
		undoable = true;
		mount();
		const dialog = await openDialog();
		await waitFor(() => expect(dialog.textContent).toContain("2 rules"));
		expect(dialog.textContent).not.toContain("still undo");
		await confirm();
		await waitFor(() => expect(signedOut).toEqual(["all"]));
		expect(order).toEqual(["delete"]);
	});

	test("a mail that was being sent is not called cancelled", async () => {
		remove = () => jsonResponse({ ok: true, data: { midSend: 1 } });
		mount();
		await openDialog();
		await confirm();
		await waitFor(() => expect(toasts[0]?.description).toBe("1 scheduled message was being sent at that moment, so it may still go out. Look in Sent."));
	});

	test("when the database is down the dialog says so, nobody is signed out, and the device keeps its copies", async () => {
		await writersOn();
		remove = () => jsonResponse({ ok: false, error: "Couldn't reach the database.", code: "db_unavailable", hint: "Try again in a few seconds.", retryable: true }, 503);
		mount();
		await openDialog();
		await confirm();
		expect((await screen.findByRole("alert")).textContent).toContain("Couldn't reach the database.");
		expect(toasts).toEqual([]);
		expect(signedOut).toEqual([]);
		expect(saved()).toEqual([true, true]);
		calls = [];
		await act(async () => void window.dispatchEvent(new Event("focus")));
		await waitFor(() => expect(calls.map((c) => c.url)).toEqual(expect.arrayContaining(["/api/overview/board", "/api/tour"])));
	});

	test("when only the sign-out fails, the user hears that the data is gone", async () => {
		signOutFails = true;
		mount();
		await openDialog();
		await confirm();
		await waitFor(() => expect(toasts.map((t) => t.kind)).toEqual(["success", "error"]));
		expect(toasts[1]).toMatchObject({ title: "Raven couldn't sign you out", description: expect.stringContaining("The saved data is deleted.") });
	});

	test("when the list can't load there is no delete button, and Try again loads it", async () => {
		counts = () => jsonResponse({ ok: false, error: "Couldn't reach the database.", code: "db_unavailable", hint: "", retryable: true }, 503);
		mount();
		await openDialog();
		expect((await screen.findByRole("alert")).textContent).toContain("Couldn't reach the database.");
		expect(screen.queryByRole("button", { name: "Delete and sign out" })).toBeNull();
		counts = () => jsonResponse({ ok: true, data: COUNTS });
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		await screen.findByText("2 rules, with their history");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	test("a server without a database has nothing to delete", async () => {
		counts = () => jsonResponse({ ok: true, data: null });
		mount();
		const dialog = await openDialog();
		await waitFor(() => expect(dialog.textContent).toContain("This Raven has no database"));
		expect(screen.queryByRole("button", { name: "Delete and sign out" })).toBeNull();
	});
});
