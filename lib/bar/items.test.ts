import { describe, expect, test } from "bun:test";
import { parseBarAction } from "@/desktop/bridge";
import { mailtoDraft } from "@/lib/mail/headers";
import type { MailSummary } from "@/lib/mail/types";
import { BAR_MESSAGES, BAR_PEOPLE, BAR_QUERY_MAX, BAR_SEARCH_MAX, barGroups, flatItems, hitsFor, searchable, type BarInput } from "./items";

const ACCOUNT = "a914AqywLh1lHeV4gfVZQ0";

const contacts = [
	{ name: "Maya Chen", address: "maya@studio.example", score: 9 },
	{ name: "Marcus Webb", address: "marcus@webb.example", score: 7 },
	{ name: "Mara Ito", address: "mara@ito.example", score: 5 },
	{ name: "Mason Reed", address: "mason@reed.example", score: 3 },
	{ address: "billing@maple.example", score: 2 },
	{ name: "Me", address: "me@home.example", score: 99 },
];

const message = (uid: string, subject: string, from = { name: "Maya Chen", address: "maya@studio.example" }): MailSummary => ({
	uid,
	folder: "INBOX",
	subject,
	from,
	to: [],
	preview: "",
	date: "2026-12-18T09:00:00.000Z",
	flags: { seen: true, flagged: false, answered: false, draft: false },
	hasAttachments: false,
});

const groups = (query: string, over: Partial<BarInput> = {}) => barGroups({ account: ACCOUNT, self: "me@home.example", query, contacts, messages: [], ...over });
const labels = (query: string, over: Partial<BarInput> = {}) => flatItems(groups(query, over)).map((item) => item.label);

describe("barGroups with nothing typed", () => {
	test("offers the four places to start", () => {
		expect(groups("   ")).toEqual([
			{
				heading: "Start",
				items: [
					{ id: "compose", icon: "write", label: "Write a new email", action: { kind: "compose", account: ACCOUNT } },
					{ id: "page:mail", icon: "inbox", label: "Open the Inbox", action: { kind: "page", account: ACCOUNT, page: "mail" } },
					{ id: "page:overview", icon: "overview", label: "Open Overview", action: { kind: "page", account: ACCOUNT, page: "overview" } },
					{ id: "page:people", icon: "people", label: "Open People", action: { kind: "page", account: ACCOUNT, page: "people" } },
				],
			},
		]);
	});

	test("shows no mail and no people, even if some were loaded", () => {
		expect(labels("", { messages: [message("1", "Secret plan")] })).not.toContain("Secret plan");
	});
});

describe("barGroups with a name typed", () => {
	test("people you write with come first, each with a way to write to them", () => {
		const [people] = groups("ma");
		expect(people!.heading).toBe("People");
		expect(people!.items.map((item) => item.label)).toEqual(["Maya Chen", "Marcus Webb", "Mara Ito"]);
		expect(people!.items).toHaveLength(BAR_PEOPLE);
		expect(people!.items[0]).toEqual({
			id: "person:maya@studio.example",
			icon: "person",
			label: "Maya Chen",
			hint: "maya@studio.example",
			action: { kind: "person", account: ACCOUNT, address: "maya@studio.example" },
			alt: { label: "Write to Maya Chen", action: { kind: "compose", account: ACCOUNT, to: "maya@studio.example" } },
		});
	});

	test("a contact with no name shows its address", () => {
		const item = flatItems(groups("billing")).find((candidate) => candidate.icon === "person");
		expect(item?.label).toBe("billing@maple.example");
		expect(item?.hint).toBe("Person page");
	});

	test("your own address is never offered as a person", () => {
		expect(labels("me")).not.toContain("Me");
	});

	test("then Inbox mail that matches, then search, then ask", () => {
		const found = [message("7", "Marble samples"), message("8", "   ", { name: "", address: "noreply@shop.example" })];
		expect(groups("mar", { messages: found }).map((group) => group.heading)).toEqual(["People", "In the Inbox", "More"]);
		const items = flatItems(groups("mar", { messages: found }));
		expect(items.find((item) => item.id === "message:INBOX:7")).toEqual({
			id: "message:INBOX:7",
			icon: "message",
			label: "Marble samples",
			hint: "Maya Chen",
			action: { kind: "message", account: ACCOUNT, folder: "INBOX", uid: "7" },
		});
		expect(items.find((item) => item.id === "message:INBOX:8")).toMatchObject({ label: "(no subject)", hint: "noreply@shop.example" });
		expect(items.slice(-2).map((item) => item.label)).toEqual(["Search the Inbox for “mar”", "Ask your inbox: mar"]);
	});

	test("shows at most five messages", () => {
		const many = Array.from({ length: 9 }, (_, index) => message(String(index + 1), `Note ${index + 1}`));
		expect(flatItems(groups("note", { messages: many })).filter((item) => item.icon === "message")).toHaveLength(BAR_MESSAGES);
	});

	test("one letter is too little to search with, so stale hits are not shown", () => {
		expect(searchable("m")).toBe(false);
		const items = flatItems(groups("m", { messages: [message("7", "Marble samples")] }));
		expect(items.some((item) => item.icon === "message" || item.icon === "search")).toBe(false);
		expect(items.at(-1)?.label).toBe("Ask your inbox: m");
	});
});

describe("barGroups with an address typed", () => {
	test("offers to write to it and to open its page, before anything else", () => {
		const items = flatItems(groups("  Ada@Example.test "));
		expect(items[0]).toEqual({ id: "compose:ada@example.test", icon: "write", label: "Write to ada@example.test", action: { kind: "compose", account: ACCOUNT, to: "ada@example.test" } });
		expect(items[1]).toMatchObject({ id: "person:ada@example.test", action: { kind: "person", account: ACCOUNT, address: "ada@example.test" } });
	});

	test("a known address is not listed twice", () => {
		const ids = flatItems(groups("maya@studio.example")).map((item) => item.id);
		expect(ids.filter((id) => id === "person:maya@studio.example")).toHaveLength(1);
	});
});

describe("barGroups with a question typed", () => {
	test("asking comes first", () => {
		const found = groups("who is waiting on me?", { messages: [message("3", "Waiting on the quote")] });
		expect(found[0]).toEqual({ heading: "Ask", items: [{ id: "ask", icon: "ask", label: "Ask your inbox: who is waiting on me?", action: { kind: "ask", account: ACCOUNT, question: "who is waiting on me?" } }] });
		expect(flatItems(found).filter((item) => item.id === "ask")).toHaveLength(1);
		expect(found.at(-1)).toMatchObject({ heading: "More", items: [{ id: "search" }] });
	});

	test("a command is a question too: it goes to Ask, which shows its list before anything changes", () => {
		const found = groups("archive everything from maya");
		expect(found[0]!.heading).toBe("Ask");
		expect(flatItems(found).every((item) => ["ask", "search", "person"].includes(item.icon))).toBe(true);
	});
});

describe("what the bar hands the desktop app", () => {
	test("long text is cut to what Ask takes, and is too long to search with", () => {
		const long = `why ${"x".repeat(BAR_QUERY_MAX)}`;
		const items = flatItems(groups(long));
		expect(items.map((item) => item.id)).toEqual(["ask"]);
		const [ask] = items;
		expect(ask!.action).toMatchObject({ kind: "ask" });
		expect((ask!.action as { question: string }).question).toHaveLength(BAR_QUERY_MAX);
		expect(searchable("x".repeat(BAR_SEARCH_MAX))).toBe(true);
		expect(searchable("x".repeat(BAR_SEARCH_MAX + 1))).toBe(false);
	});

	test("line breaks and tabs in pasted text become spaces", () => {
		const [ask] = flatItems(groups("who\twrote\r\nabout the   launch?"));
		expect(ask!.action).toEqual({ kind: "ask", account: ACCOUNT, question: "who wrote about the launch?" });
	});

	test("every action, main or alternate, passes the desktop app's own check unchanged", () => {
		const found = [message("7", "Marble samples"), message("4294967295", "Edge")];
		for (const query of ["", "ma", "maya@studio.example", "who is waiting on me?", "dev@localhost", "x&acct=evil#/settings", `why ${"x".repeat(BAR_QUERY_MAX)}`]) {
			for (const item of flatItems(groups(query, { messages: found }))) {
				expect(parseBarAction(item.action)).toEqual(item.action);
				if (item.alt) expect(parseBarAction(item.alt.action)).toEqual(item.alt.action);
			}
		}
	});

	test("a blank compose link opens an empty draft", () => {
		expect(mailtoDraft("mailto:")).toEqual({ to: "", subject: "", text: "" });
		expect(mailtoDraft(`mailto:${encodeURIComponent("a+b@c.test")}`)).toMatchObject({ to: "a+b@c.test" });
	});
});

describe("hitsFor", () => {
	const found = { term: "inv", messages: [message("1", "Invoice 42")] };

	test("keeps what was found while you type more of the same word", () => {
		expect(hitsFor("inv", found)).toEqual(found.messages);
		expect(hitsFor(" Invoice ", found)).toEqual(found.messages);
	});

	test("drops it once the text is about something else", () => {
		expect(hitsFor("in", found)).toEqual([]);
		expect(hitsFor("receipt", found)).toEqual([]);
		expect(hitsFor("", found)).toEqual([]);
	});

	test("nothing found yet is nothing shown", () => {
		expect(hitsFor("inv", undefined)).toEqual([]);
		expect(hitsFor("", { term: "", messages: found.messages })).toEqual([]);
	});
});
