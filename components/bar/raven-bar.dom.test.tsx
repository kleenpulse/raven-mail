import { jsonResponse, router } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { BarAction, RavenBarBridge } from "@/lib/desktop/bar";

const { render, screen, cleanup, waitFor, fireEvent, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { RavenBar, BAR_SEARCH_DELAY_MS } = await import("./raven-bar");
const { ACCOUNT_HEADER } = await import("@/lib/account-request");
const { parseBarAction } = await import("@/desktop/bridge");

const ACCOUNT = { key: "a914AqywLh1lHeV4gfVZQ0", email: "me@home.example" };
const OTHER = { key: "b914AqywLh1lHeV4gfVZQ0", email: "me@work.example" };

const contacts = [
	{ name: "Maya Chen", address: "maya@studio.example", score: 9 },
	{ name: "Marcus Webb", address: "marcus@webb.example", score: 7 },
];

const hit = (uid: string, subject: string) => ({
	uid,
	folder: "INBOX",
	subject,
	from: { name: "Maya Chen", address: "maya@studio.example" },
	to: [],
	preview: "",
	date: "2026-12-18T09:00:00.000Z",
	flags: { seen: true, flagged: false, answered: false, draft: false },
	hasAttachments: false,
});

type Call = { url: string; account: string | null };

let calls: Call[] = [];
let acted: BarAction[] = [];
let hidden = 0;
let found: Record<string, ReturnType<typeof hit>[]> = {};
let status = 200;
const realFetch = globalThis.fetch;

beforeEach(() => {
	calls = [];
	acted = [];
	hidden = 0;
	found = {};
	status = 200;
	const bridge: RavenBarBridge = { act: (action) => void acted.push(action), hide: () => void (hidden += 1) };
	window.ravenBar = bridge;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input), "http://localhost:3000");
		calls.push({ url: `${url.pathname}${url.search}`, account: new Headers(init?.headers).get(ACCOUNT_HEADER) });
		if (status !== 200) return jsonResponse({ ok: false, error: "nope" }, status);
		if (url.pathname === "/api/mail/contacts") return jsonResponse({ ok: true, data: contacts });
		if (url.pathname === "/api/mail/messages") return jsonResponse({ ok: true, data: { messages: found[url.searchParams.get("q") ?? ""] ?? [], count: 0 } });
		return jsonResponse({ ok: false, error: "unexpected" }, 500);
	}) as typeof fetch;
});

afterEach(() => {
	cleanup();
	delete window.ravenBar;
	globalThis.fetch = realFetch;
});

let client = new QueryClient();

async function idle() {
	await waitFor(() => expect(client.isFetching()).toBe(0));
	await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
}

async function mount(account: typeof ACCOUNT | null = ACCOUNT) {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const tree = (who: typeof ACCOUNT | null) => (
		<QueryClientProvider client={client}>
			<RavenBar account={who} />
		</QueryClientProvider>
	);
	const view = render(tree(account));
	await idle();
	return { rerender: (who: typeof ACCOUNT | null) => view.rerender(tree(who)) };
}

function scene(name: string, body: () => Promise<void>) {
	test(name, async () => {
		try {
			await body();
		} finally {
			cleanup();
		}
	});
}

const box = () => screen.getByRole("combobox") as HTMLInputElement;
const options = () => screen.queryAllByRole("option").map((option) => option.textContent ?? "");
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const settle = async (ms = BAR_SEARCH_DELAY_MS + 60) => {
	await act(async () => await new Promise((resolve) => setTimeout(resolve, ms)));
	await idle();
};
const searches = () => calls.filter((call) => call.url.startsWith("/api/mail/messages"));

describe("RavenBar with no mailbox signed in", () => {
	test("says to sign in, shows no box, and asks the server for nothing", async () => {
		await mount(null);
		expect(screen.getByText("Sign in to Raven to use the bar.")).toBeTruthy();
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.queryAllByRole("option")).toHaveLength(0);
		await settle();
		expect(calls).toEqual([]);
	});

	test("Open Raven only opens the main window", async () => {
		await mount(null);
		fireEvent.click(screen.getByRole("button", { name: "Open Raven" }));
		expect(acted).toEqual([{ kind: "open" }]);
	});

	test("Escape closes it", async () => {
		await mount(null);
		fireEvent.keyDown(screen.getByRole("button", { name: "Open Raven" }), { key: "Escape" });
		expect(hidden).toBe(1);
	});
});

describe("RavenBar", () => {
	scene("starts with four places to go and says which mailbox it acts for", async () => {
		await mount();
		expect(options()).toEqual(["Write a new email", "Open the Inbox", "Open Overview", "Open People"]);
		expect(screen.getByText("me@home.example")).toBeTruthy();
		await waitFor(() => expect(calls).toEqual([{ url: "/api/mail/contacts", account: ACCOUNT.key }]));
	});

	scene("Enter runs the highlighted row, for this mailbox, and empties the box", async () => {
		await mount();
		type("x");
		type("");
		fireEvent.keyDown(box(), { key: "Enter" });
		expect(acted).toEqual([{ kind: "compose", account: ACCOUNT.key }]);
		fireEvent.click(screen.getByRole("option", { name: "Open People" }));
		expect(acted[1]).toEqual({ kind: "page", account: ACCOUNT.key, page: "people" });
	});

	scene("a name finds the people you write with; Enter opens the page, the modifier writes", async () => {
		await mount();
		await waitFor(() => expect(calls).toHaveLength(1));
		type("may");
		await waitFor(() => expect(options()[0]).toContain("Maya Chen"));
		expect(screen.getByText("Write to Maya Chen")).toBeTruthy();
		fireEvent.keyDown(box(), { key: "Enter", ctrlKey: true });
		expect(acted).toEqual([{ kind: "compose", account: ACCOUNT.key, to: "maya@studio.example" }]);
		expect(box().value).toBe("");
		type("may");
		await waitFor(() => expect(options()[0]).toContain("Maya Chen"));
		fireEvent.keyDown(box(), { key: "Enter" });
		expect(acted[1]).toEqual({ kind: "person", account: ACCOUNT.key, address: "maya@studio.example" });
	});

	scene("the modifier does nothing on a row with no second action", async () => {
		await mount();
		type("x");
		type("");
		fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
		expect(acted).toEqual([]);
	});

	scene("searches the Inbox of this mailbox once typing stops, and opens a hit", async () => {
		found = { invoice: [hit("42", "Invoice for March")] };
		await mount();
		type("inv");
		type("invoice");
		expect(searches()).toEqual([]);
		await settle();
		expect(searches()).toEqual([{ url: "/api/mail/messages?folder=INBOX&q=invoice&limit=5", account: ACCOUNT.key }]);
		await waitFor(() => expect(options()).toContain("Invoice for MarchMaya Chen"));
		fireEvent.click(screen.getByRole("option", { name: /Invoice for March/ }));
		expect(acted).toEqual([{ kind: "message", account: ACCOUNT.key, folder: "INBOX", uid: "42" }]);
	});

	scene("one letter is not searched", async () => {
		await mount();
		type("i");
		await settle();
		expect(searches()).toEqual([]);
		expect(options()).toEqual(["Ask your inbox: i"]);
	});

	scene("hits for other text are not shown under new text", async () => {
		found = { invoice: [hit("42", "Invoice for March")] };
		await mount();
		type("invoice");
		await settle();
		await waitFor(() => expect(options().join("|")).toContain("Invoice for March"));
		type("receipt");
		expect(options().join("|")).not.toContain("Invoice for March");
		await settle();
		expect(options().join("|")).not.toContain("Invoice for March");
	});

	scene("a question puts asking first and hands over the words as typed", async () => {
		await mount();
		type("who is waiting on me?");
		expect(options()[0]).toBe("Ask your inbox: who is waiting on me?");
		fireEvent.keyDown(box(), { key: "Enter" });
		expect(acted).toEqual([{ kind: "ask", account: ACCOUNT.key, question: "who is waiting on me?" }]);
	});

	scene("an address offers to write to it", async () => {
		await mount();
		type("ada@example.test");
		expect(options().slice(0, 2)).toEqual(["Write to ada@example.test", "ada@example.testPerson page"]);
		fireEvent.keyDown(box(), { key: "Enter" });
		expect(acted).toEqual([{ kind: "compose", account: ACCOUNT.key, to: "ada@example.test" }]);
	});

	scene("everything it sends passes the desktop app's check", async () => {
		found = { marble: [hit("7", "Marble samples")] };
		await mount();
		type("marble");
		await settle();
		await waitFor(() => expect(options().join("|")).toContain("Marble samples"));
		const rows = screen.getAllByRole("option").length;
		for (let index = 0; index < rows; index++) {
			fireEvent.click(screen.getAllByRole("option")[index]!);
			type("marble");
			await settle();
			await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(rows));
		}
		expect(rows).toBeGreaterThanOrEqual(3);
		expect(acted).toHaveLength(rows);
		for (const action of acted) expect(parseBarAction(action)).toEqual(action);
	});

	scene("Escape empties the box first, then closes the bar", async () => {
		await mount();
		type("maya");
		fireEvent.keyDown(box(), { key: "Escape" });
		expect(box().value).toBe("");
		expect(hidden).toBe(0);
		fireEvent.keyDown(box(), { key: "Escape" });
		expect(hidden).toBe(1);
		expect(acted).toEqual([]);
	});

	scene("losing focus empties the box, so nothing typed is left behind", async () => {
		found = { invoice: [hit("42", "Invoice for March")] };
		await mount();
		type("invoice");
		await settle();
		await waitFor(() => expect(options().join("|")).toContain("Invoice for March"));
		act(() => void window.dispatchEvent(new Event("blur")));
		expect(box().value).toBe("");
		expect(options()).toEqual(["Write a new email", "Open the Inbox", "Open Overview", "Open People"]);
		await settle();
		expect(searches()).toHaveLength(1);
	});

	scene("coming back asks the server who is signed in", async () => {
		await mount();
		expect(router.refresh).toHaveBeenCalledTimes(0);
		act(() => void window.dispatchEvent(new Event("focus")));
		expect(router.refresh).toHaveBeenCalledTimes(1);
	});

	scene("a signed-out answer asks the server again and shows no mail", async () => {
		status = 401;
		await mount();
		await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
		type("invoice");
		await settle();
		expect(options().some((label) => label.includes("Invoice"))).toBe(false);
	});

	scene("another mailbox starts clean and asks with its own key", async () => {
		found = { invoice: [hit("42", "Invoice for March")] };
		const view = await mount();
		type("invoice");
		await settle();
		await waitFor(() => expect(options().join("|")).toContain("Invoice for March"));
		calls = [];
		view.rerender(OTHER);
		await settle(5);
		expect(box().value).toBe("");
		expect(screen.getByText("me@work.example")).toBeTruthy();
		await waitFor(() => expect(calls).toEqual([{ url: "/api/mail/contacts", account: OTHER.key }]));
		fireEvent.click(screen.getByRole("option", { name: "Open the Inbox" }));
		expect(acted).toEqual([{ kind: "page", account: OTHER.key, page: "mail" }]);
	});

	scene("outside the desktop app's bar window it does nothing", async () => {
		delete window.ravenBar;
		await mount();
		fireEvent.click(screen.getByRole("option", { name: "Open the Inbox" }));
		fireEvent.keyDown(box(), { key: "Escape" });
		expect(acted).toEqual([]);
		expect(hidden).toBe(0);
	});
});
