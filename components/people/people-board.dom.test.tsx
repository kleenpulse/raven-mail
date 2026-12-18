import { jsonResponse, router } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { PersonPage } from "@/lib/insights/person";
import type { SenderStat, ThreadRef } from "@/lib/insights/types";

const { render, screen, cleanup, waitFor, fireEvent, within } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { PeopleBoard } = await import("./people-board");
const { SenderName } = await import("./sender-name");
const { ACCOUNT_HEADER } = await import("@/lib/account-request");
const { useComposeStore } = await import("@/lib/store/compose");

const NOW = Date.UTC(2026, 8, 24, 15, 0);
const HOUR = 3_600_000;
const MAYA = "maya@northwind.example";
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

function thread(uid: string, subject: string, hours: number, folder = "INBOX"): ThreadRef {
	return { folder, uid, messageId: `<${uid}@nw>`, subject, from: { name: "Maya Chen", address: MAYA }, date: ago(hours), ageHours: hours };
}

function page(over: Partial<PersonPage> = {}): PersonPage {
	const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-${i < 5 ? "08" : "09"}-${String(i < 5 ? 26 + i + 1 : i - 4).padStart(2, "0")}`, received: 0, sent: 0 }));
	days[29] = { ...days[29]!, received: 2, sent: 1 };
	days[20] = { ...days[20]!, received: 1, sent: 2 };
	return {
		v: 1,
		person: { name: "Maya Chen", address: MAYA },
		domain: "northwind.example",
		kind: "person",
		bucket: "people",
		windowDays: 30,
		openDays: 14,
		truncated: false,
		syncedAt: ago(0),
		received: 3,
		unread: 1,
		sent: 3,
		lastAt: ago(20),
		days,
		yourReply: { medianMin: 180, samples: 2 },
		theirReply: { medianMin: null, samples: 1 },
		clock: { offsetMin: 120, at: ago(20) },
		needsReply: [thread("5", "Sign-off?", 20)],
		waitingOn: [{ ...thread("9", "Re: Budget", 72, "Sent"), to: { name: "Maya Chen", address: MAYA }, baselineHours: 3 }],
		conversations: [
			{ ...thread("5", "Sign-off?", 20), messages: 1, lastFrom: "them", unread: true },
			{ ...thread("9", "Re: Budget", 72, "Sent"), messages: 4, lastFrom: "you", unread: false },
		],
		conversationsTotal: 2,
		files: [{ ...thread("5", "Sign-off?", 20), bytes: 48_000 }],
		filesTotal: 1,
		...over,
	};
}

function sender(over: Partial<SenderStat>): SenderStat {
	return {
		address: MAYA,
		name: "Maya Chen",
		domain: "northwind.example",
		category: "primary",
		bucket: "people",
		count: 3,
		unread: 1,
		sentToThem: 2,
		lastAt: ago(20),
		daily: [],
		weekly: [0, 0, 1, 2],
		yourReplyMedianMin: 180,
		theirReplyMedianMin: null,
		needsReply: 1,
		recent: [],
		...over,
	};
}

const account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const realFetch = globalThis.fetch;
let calls: { url: string; account: string | null }[] = [];
let person: () => Response = () => jsonResponse({ ok: true, data: page() });
let followUps: unknown[] = [];
let senders: SenderStat[] = [];

beforeEach(() => {
	setSystemTime(new Date(NOW));
	calls = [];
	followUps = [];
	senders = [];
	person = () => jsonResponse({ ok: true, data: page() });
	router.push.mockClear();
	globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
		const url = String(input);
		calls.push({ url, account: new Headers(init.headers).get(ACCOUNT_HEADER) });
		if (url.startsWith("/api/people?")) return person();
		if (url.startsWith("/api/follow-ups")) return jsonResponse({ ok: true, data: followUps });
		if (url.startsWith("/api/overview?")) return jsonResponse({ ok: true, data: { senders } });
		return jsonResponse({ ok: false, error: "unexpected" }, 500);
	}) as typeof fetch;
});

afterEach(() => {
	cleanup();
	setSystemTime();
	globalThis.fetch = realFetch;
	useComposeStore.getState().closeCompose();
});

function open(search: string) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<NuqsTestingAdapter searchParams={search} hasMemory>
			<QueryClientProvider client={client}>
				<AccountProvider account={account}>
					<PeopleBoard />
				</AccountProvider>
			</QueryClientProvider>
		</NuqsTestingAdapter>,
	);
}

const asked = () => calls.filter((c) => c.url.startsWith("/api/people?"));
const stats = () => screen.getByRole("region", { name: "Numbers for the last 30 days" });
const tile = (label: string) => within(stats()).getByText(label).parentElement as HTMLElement;
const href = (name: string | RegExp) => screen.getAllByRole("link", { name })[0]!.getAttribute("href");

describe("a person page", () => {
	test("asks for the address once, lower-cased, for the mailbox on screen", async () => {
		open("?a=Maya%40Northwind.Example");
		await waitFor(() => expect(screen.getByRole("heading", { name: "Maya Chen" })).toBeTruthy());
		expect(asked()).toHaveLength(1);
		const url = new URL(asked()[0]!.url, "http://x");
		expect(url.searchParams.get("address")).toBe(MAYA);
		expect(url.searchParams.get("tz")).toBeTruthy();
		expect(asked()[0]!.account).toBe("k-home");
		expect(screen.getByText(MAYA)).toBeTruthy();
	});

	test("every count says the days it covers", async () => {
		open(`?a=${MAYA}`);
		await waitFor(() => expect(stats()).toBeTruthy());
		expect(tile("From them").textContent).toBe("From them3last 30 days · 1 unread");
		expect(tile("To them").textContent).toBe("To them3last 30 days · sent or copied");
		expect(screen.getByText("last 30 days · busiest day 2")).toBeTruthy();
		expect(screen.getByText("2 conversations · last 30 days")).toBeTruthy();
		expect(screen.getByText("1 email · last 30 days")).toBeTruthy();
		expect(screen.getByText("Waiting on your reply · last 14 days")).toBeTruthy();
		expect(screen.getByText("You wrote last, no reply yet · last 14 days")).toBeTruthy();
	});

	test("a reply time names the replies behind it, and too few replies give no time", async () => {
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("You reply in")).toBeTruthy());
		expect(tile("You reply in").textContent).toBe("You reply in3hMedian of 2 replies · last 30 days");
		expect(tile("They reply in").textContent).toBe("They reply inToo few replies1 reply in the last 30 days. It takes 2 to give a time.");
	});

	test("the local time says where it comes from and how old that is", async () => {
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Likely local time")).toBeTruthy());
		const card = screen.getByText("Likely local time").parentElement as HTMLElement;
		expect(within(card).getByText("5:00 pm")).toBeTruthy();
		expect(card.textContent).toContain("the time zone on their last email (UTC+2), sent 20h ago");
		expect(card.textContent).toContain("It can be wrong");
	});

	test("no stamped mail, no local time", async () => {
		person = () => jsonResponse({ ok: true, data: page({ clock: null }) });
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Conversations")).toBeTruthy());
		expect(screen.queryByText("Likely local time")).toBeNull();
	});

	test("open items and conversations link to the mail itself", async () => {
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Open between you")).toBeTruthy());
		const open_ = screen.getByText("Open between you").closest("section") as HTMLElement;
		expect(within(open_).getByRole("link", { name: /Sign-off\?/ }).getAttribute("href")).toBe("/mail?folder=INBOX&uid=5&mid=%3C5%40nw%3E");
		expect(within(open_).getByRole("link", { name: /Re: Budget/ }).getAttribute("href")).toBe("/mail?folder=Sent&uid=9&mid=%3C9%40nw%3E");
		const list = screen.getByText("Conversations").closest("section") as HTMLElement;
		expect(within(list).getByText("1 email between you · they wrote last")).toBeTruthy();
		expect(within(list).getByText("4 emails between you · you wrote last")).toBeTruthy();
		expect(within(list).getByRole("img", { name: "Unread" })).toBeTruthy();
		expect(within(list).getByRole("link", { name: "Search the Inbox" }).getAttribute("href")).toBe("/mail?q=maya%40northwind.example");
	});

	test("a cut list says it shows the newest ones", async () => {
		person = () => jsonResponse({ ok: true, data: page({ conversationsTotal: 42, filesTotal: 20 }) });
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("newest 2 of 42 · last 30 days")).toBeTruthy());
		expect(screen.getByText("newest 1 of 20 · last 30 days")).toBeTruthy();
	});

	test("only reminders addressed to this person are listed", async () => {
		followUps = [
			{ id: "f1", messageId: "<a@r>", subject: "Contract draft", to: `Maya Chen <${MAYA.toUpperCase()}>, omar@harbor.example`, folder: "Sent", uid: "31", dueAt: ago(2), due: true, status: "open", createdAt: ago(80), updatedAt: ago(80) },
			{ id: "f2", messageId: "<b@r>", subject: "Other thing", to: "notmaya@northwind.example", folder: "Sent", uid: "32", dueAt: ago(2), due: true, status: "open", createdAt: ago(80), updatedAt: ago(80) },
		];
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Reminders you set")).toBeTruthy());
		expect(screen.getByRole("link", { name: /Contract draft/ }).getAttribute("href")).toBe("/mail?folder=Sent&uid=31&mid=%3Ca%40r%3E");
		expect(screen.queryByText("Other thing")).toBeNull();
	});

	test("nothing open says so, with its window", async () => {
		person = () => jsonResponse({ ok: true, data: page({ needsReply: [], waitingOn: [] }) });
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Nothing is waiting on either of you in the last 14 days.")).toBeTruthy());
	});

	test("Write starts a new message to them", async () => {
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByRole("button", { name: "Write" })).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "Write" }));
		expect(useComposeStore.getState().open).toBe(true);
		expect(useComposeStore.getState().draft.to).toBe(MAYA);
	});

	test("an automated sender gets a short page: no reply times, open items or local time", async () => {
		person = () =>
			jsonResponse({
				ok: true,
				data: page({ kind: "machine", person: { name: "Reads Digest", address: "digest@reads.example" }, yourReply: null, theirReply: null, clock: null, needsReply: [], waitingOn: [] }),
			});
		open("?a=digest@reads.example");
		await waitFor(() => expect(screen.getByText("Automated sender")).toBeTruthy());
		expect(screen.getByText("This looks like an automated sender, so reply times and open items are left out.")).toBeTruthy();
		expect(within(stats()).getByText("From this address")).toBeTruthy();
		expect(within(stats()).getByText("To this address")).toBeTruthy();
		expect(screen.queryByText("You reply in")).toBeNull();
		expect(screen.queryByText("They reply in")).toBeNull();
		expect(screen.queryByText("Open between you")).toBeNull();
		expect(screen.queryByText("Likely local time")).toBeNull();
		expect(screen.getByText("Conversations")).toBeTruthy();
	});

	test("your own address is marked as yours", async () => {
		person = () => jsonResponse({ ok: true, data: page({ kind: "self", yourReply: null, theirReply: null, clock: null, needsReply: [], waitingOn: [] }) });
		open("?a=me@home.example");
		await waitFor(() => expect(screen.getByText("Your own address")).toBeTruthy());
		expect(screen.getByText("This is one of your own addresses, so reply times and open items are left out.")).toBeTruthy();
		expect(screen.queryByText("You reply in")).toBeNull();
		expect(screen.queryByText("Open between you")).toBeNull();
	});

	test("a cut mailbox read says so", async () => {
		person = () => jsonResponse({ ok: true, data: page({ truncated: true }) });
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Based on the latest 1,500 messages per folder.")).toBeTruthy());
	});

	test("an address with no mail in the window gets a plain empty state", async () => {
		person = () =>
			jsonResponse({
				ok: true,
				data: page({ person: { name: "Sam", address: "sam@nowhere.example" }, received: 0, sent: 0, unread: 0, lastAt: null, conversations: [], conversationsTotal: 0, files: [], filesTotal: 0, needsReply: [], waitingOn: [], clock: null }),
			});
		open("?a=sam@nowhere.example");
		await waitFor(() => expect(screen.getByText("No mail with this address in the last 30 days")).toBeTruthy());
		expect(screen.getByRole("heading", { name: "sam@nowhere.example" })).toBeTruthy();
		expect(screen.getAllByText("sam@nowhere.example")).toHaveLength(1);
		expect(screen.queryByText("Sam")).toBeNull();
		expect(href("Search the Inbox")).toBe("/mail?q=sam%40nowhere.example");
		expect(screen.queryByRole("region", { name: "Numbers for the last 30 days" })).toBeNull();
		expect(screen.queryByText("Conversations")).toBeNull();
	});

	test("your own address with no mail to yourself still says it is yours", async () => {
		person = () =>
			jsonResponse({
				ok: true,
				data: page({ kind: "self", received: 0, sent: 0, unread: 0, lastAt: null, conversations: [], conversationsTotal: 0, files: [], filesTotal: 0, needsReply: [], waitingOn: [], clock: null, yourReply: null, theirReply: null }),
			});
		open("?a=me@home.example");
		await waitFor(() => expect(screen.getByText("No mail with this address in the last 30 days")).toBeTruthy());
		expect(screen.getByText("Your own address")).toBeTruthy();
	});

	test.each(["?a=%3Cscript%3Ealert(1)%3C%2Fscript%3E", "?a=maya", "?a=", "?a=Maya%20%3Cmaya%40northwind.example%3E"])("%s is refused without asking the server or echoing it", async (search) => {
		const view = open(search);
		expect(screen.getByText("That is not an email address")).toBeTruthy();
		expect(href("Back to People")).toBe("/people");
		await new Promise((r) => setTimeout(r, 20));
		expect(asked()).toEqual([]);
		expect(view.container.textContent).not.toContain("script");
		expect(view.container.querySelector("script")).toBeNull();
	});

	test("a failed load says so and Try again asks once more", async () => {
		person = () => jsonResponse({ ok: false, error: "Mailbox is busy." }, 503);
		open(`?a=${MAYA}`);
		await waitFor(() => expect(screen.getByText("Couldn't load this page")).toBeTruthy());
		expect(screen.getByText("Mailbox is busy.")).toBeTruthy();
		person = () => jsonResponse({ ok: true, data: page() });
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		await waitFor(() => expect(stats()).toBeTruthy());
		expect(asked()).toHaveLength(2);
	});
});

describe("the People list", () => {
	test("lists people only, each linked to their page", async () => {
		senders = [
			sender({}),
			sender({ address: "Omar+Work@Harbor.example", name: "Omar Haddad", needsReply: 0, count: 7, sentToThem: 5 }),
			sender({ address: "digest@reads.example", name: "Reads Digest", bucket: "newsletters", needsReply: 0 }),
		];
		open("");
		await waitFor(() => expect(screen.getByRole("list", { name: "People" })).toBeTruthy());
		const list = screen.getByRole("list", { name: "People" });
		expect(within(list).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/people?a=maya%40northwind.example", "/people?a=omar%2Bwork%40harbor.example"]);
		expect(within(list).getByText("7 from them · 5 to them · 20h ago")).toBeTruthy();
		expect(within(list).getByText("1 reply owed")).toBeTruthy();
		expect(screen.queryByText("Reads Digest")).toBeNull();
		expect(screen.getByText("Who wrote to you most · Inbox + Sent · last 30 days")).toBeTruthy();
		expect(asked()).toEqual([]);
	});

	test("no people yet says how to open anyone else", async () => {
		open("");
		await waitFor(() => expect(screen.getByText("No people yet")).toBeTruthy());
	});

	test("the address box opens a page for a full address only", async () => {
		open("");
		const box = screen.getByLabelText("Email address");
		fireEvent.change(box, { target: { value: "maya" } });
		fireEvent.submit(box.closest("form") as HTMLFormElement);
		expect(screen.getByRole("alert").textContent).toBe("Type one full email address.");
		expect(box.getAttribute("aria-invalid")).toBe("true");
		expect(router.push).not.toHaveBeenCalled();
		fireEvent.change(box, { target: { value: "  Maya@Northwind.Example " } });
		expect(screen.queryByRole("alert")).toBeNull();
		fireEvent.submit(box.closest("form") as HTMLFormElement);
		expect(router.push.mock.calls).toEqual([["/people?a=maya%40northwind.example"]]);
	});
});

describe("the sender's name in the reader", () => {
	test("links to their page", () => {
		render(<SenderName name="Maya Chen" address="Maya@Northwind.Example" />);
		const link = screen.getByRole("link", { name: "Maya Chen, open their page" });
		expect(link.getAttribute("href")).toBe("/people?a=maya%40northwind.example");
		expect(link.textContent).toBe("Maya Chen");
	});

	test("stays plain text when the address is not one", () => {
		render(<SenderName address="undisclosed-recipients:;" />);
		expect(screen.queryByRole("link")).toBeNull();
		expect(screen.getByText("undisclosed-recipients:;")).toBeTruthy();
	});
});
