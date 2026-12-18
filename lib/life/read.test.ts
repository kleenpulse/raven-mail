import { beforeEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";
import type { EnvelopeRow } from "@/lib/insights/types";
import type { MimeNode } from "@/lib/mail/mime";
import { makeSession } from "@/test/helpers/session";
import { LIFE_LIMITS, type LifeFact } from "./types";

type Stored = { messageId?: string; structure?: MimeNode; parts?: Record<string, Buffer>; binary?: boolean };

const store = new Map<number, Stored>();
const seen = { connects: 0, locks: [] as [string, unknown][], released: 0, fetches: [] as { range: number[]; query: Record<string, unknown>; options: unknown }[] };
let failBodies = false;

const client = {
	getMailboxLock: async (mailbox: string, options: unknown) => {
		seen.locks.push([mailbox, options]);
		return { release: () => void (seen.released += 1) };
	},
	fetchAll: async (range: number[], query: Record<string, unknown>, options: unknown) => {
		seen.fetches.push({ range, query, options });
		if (query.bodyStructure) {
			return range
				.filter((uid) => store.has(uid))
				.map((uid) => ({ uid, envelope: { messageId: store.get(uid)!.messageId }, bodyStructure: store.get(uid)!.structure }));
		}
		if (failBodies) throw new Error("NO fetch failed");
		const [{ key }] = query.bodyParts as [{ key: string; maxLength: number }];
		return range.map((uid) => {
			const message = store.get(uid)!;
			const raw = message.parts?.[key];
			return {
				uid,
				bodyParts: raw ? new Map([[key, raw]]) : new Map(),
				binaryParts: message.binary ? new Set([key]) : undefined,
			};
		});
	},
};

const imap = path.resolve(import.meta.dir, "../mail/imap.ts");
const realImap = await import(imap);
mock.module(imap, () => ({
	...realImap,
	withClient: async (_session: unknown, run: (c: typeof client) => Promise<unknown>) => {
		seen.connects += 1;
		return run(client);
	},
}));
const { forgetLifeFacts, readLifeFacts } = await import("./read");

const ld = (data: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head><body>Hello</body></html>`;
const invoice = { "@type": "Invoice", paymentDueDate: "2027-03-28", totalPaymentDue: { price: "82.10", priceCurrency: "GBP" } };
const BILL: LifeFact = { kind: "bill", basis: "markup", due: { date: "2027-03-28" }, amount: { value: "82.10", currency: "GBP" } };

const htmlOnly = (encoding = "7bit"): MimeNode => ({ type: "text/html", encoding, parameters: { charset: "utf-8" } });
const alternative: MimeNode = {
	type: "multipart/alternative",
	childNodes: [
		{ part: "1", type: "text/plain", encoding: "7bit", parameters: { charset: "utf-8" } },
		{ part: "2", type: "text/html", encoding: "base64", parameters: { charset: "utf-8" } },
	],
};

function row(uid: number, subject = "Your invoice", over: Partial<EnvelopeRow> = {}): EnvelopeRow {
	return {
		id: `inbox:${uid}`,
		folder: "inbox",
		path: "INBOX",
		uid,
		date: 1_800_000_000_000 + uid,
		from: { address: "billing@grid.example" },
		to: [],
		cc: [],
		subject,
		messageId: `<m${uid}@grid.example>`,
		references: [],
		seen: true,
		flagged: false,
		answered: false,
		size: 1,
		hasAttachments: false,
		attachmentBytes: 0,
		hasCalendar: false,
		autoSubmitted: false,
		bulk: false,
		...over,
	};
}

function put(uid: number, message: Stored) {
	store.set(uid, { messageId: `<m${uid}@grid.example>`, ...message });
}

const session = () => makeSession({ dev: false });

beforeEach(() => {
	store.clear();
	forgetLifeFacts();
	seen.connects = 0;
	seen.locks = [];
	seen.released = 0;
	seen.fetches = [];
	failBodies = false;
});

describe("readLifeFacts over IMAP", () => {
	test("reads a bounded slice of the HTML part and nothing else", async () => {
		put(5, { structure: alternative, parts: { "2": Buffer.from(Buffer.from(ld(invoice)).toString("base64")) } });
		const facts = await readLifeFacts(session(), [row(5)]);
		expect(facts.get("inbox:5")).toEqual([BILL]);
		expect(seen.locks).toEqual([["INBOX", { readOnly: true }]]);
		expect(seen.released).toBe(1);
		expect(seen.fetches).toHaveLength(2);
		expect(seen.fetches[0]).toEqual({ range: [5], query: { uid: true, envelope: true, bodyStructure: true }, options: { uid: true } });
		expect(seen.fetches[1]).toEqual({
			range: [5],
			query: { uid: true, bodyParts: [{ key: "2", maxLength: LIFE_LIMITS.bodyBytes }] },
			options: { uid: true, binary: true },
		});
		for (const { query } of seen.fetches) {
			expect(query).not.toHaveProperty("source");
			expect(query).not.toHaveProperty("flags");
		}
	});

	test("quoted-printable is decoded, and a part the server already decoded is not decoded twice", async () => {
		const qp = ld(invoice).replace(/=/g, "=3D");
		put(1, { structure: htmlOnly("quoted-printable"), parts: { "1": Buffer.from(qp) } });
		put(2, { structure: htmlOnly("base64"), parts: { "1": Buffer.from(ld(invoice)) }, binary: true });
		const facts = await readLifeFacts(session(), [row(1), row(2)]);
		expect(facts.get("inbox:1")).toEqual([BILL]);
		expect(facts.get("inbox:2")).toEqual([BILL]);
		expect(seen.fetches).toHaveLength(2);
		expect(seen.fetches[1]!.range).toEqual([1, 2]);
	});

	test("a mail with only a plain part is read from its words", async () => {
		put(3, { structure: { type: "text/plain", encoding: "7bit" }, parts: { "1": Buffer.from("Amount due: $48.00\nDue date: 2027-01-05") } });
		const facts = await readLifeFacts(session(), [row(3, "Your bill is ready")]);
		expect(facts.get("inbox:3")).toEqual([{ kind: "bill", basis: "text", due: { date: "2027-01-05" }, amount: { value: "48.00", currency: "$" } }]);
	});

	test("a body cut off in the middle gives nothing and does not throw", async () => {
		const whole = ld(invoice);
		put(4, { structure: htmlOnly(), parts: { "1": Buffer.from(whole.slice(0, whole.indexOf("paymentDueDate") + 20)) } });
		put(6, { structure: htmlOnly("base64"), parts: { "1": Buffer.from(Buffer.from(whole).toString("base64").slice(0, 61)) } });
		const facts = await readLifeFacts(session(), [row(4), row(6)]);
		expect(facts.get("inbox:4")).toEqual([]);
		expect(facts.get("inbox:6")).toEqual([]);
	});

	test("a mail that is not the one the Overview listed is not read", async () => {
		put(7, { messageId: "<someone-else@x.example>", structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		const facts = await readLifeFacts(session(), [row(7)]);
		expect(facts.has("inbox:7")).toBe(false);
		expect(seen.fetches).toHaveLength(1);
	});

	test("a mail that has gone is left out", async () => {
		put(8, { structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		const facts = await readLifeFacts(session(), [row(8), row(9)]);
		expect([...facts.keys()]).toEqual(["inbox:8"]);
	});

	test("a second look at the same mail opens no connection", async () => {
		put(5, { structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		put(10, { structure: { type: "image/png" } });
		const who = session();
		await readLifeFacts(who, [row(5), row(10)]);
		expect(seen.connects).toBe(1);
		const again = await readLifeFacts(who, [row(5), row(10)]);
		expect(seen.connects).toBe(1);
		expect(again.get("inbox:5")).toEqual([BILL]);
		expect(again.get("inbox:10")).toEqual([]);
	});

	test("only the mail not read before is fetched", async () => {
		put(5, { structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		put(11, { structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		const who = session();
		await readLifeFacts(who, [row(5)]);
		await readLifeFacts(who, [row(5), row(11)]);
		expect(seen.fetches.at(-2)!.range).toEqual([11]);
	});

	test("what one mailbox read is not served to another", async () => {
		put(5, { structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		await readLifeFacts(session(), [row(5)]);
		await readLifeFacts(session(), [row(5)]);
		expect(seen.connects).toBe(2);
	});

	test("a failed body fetch is not remembered as empty", async () => {
		put(5, { structure: htmlOnly(), parts: { "1": Buffer.from(ld(invoice)) } });
		const who = session();
		failBodies = true;
		expect((await readLifeFacts(who, [row(5)])).has("inbox:5")).toBe(false);
		expect(seen.released).toBe(1);
		failBodies = false;
		expect((await readLifeFacts(who, [row(5)])).get("inbox:5")).toEqual([BILL]);
		expect(seen.connects).toBe(2);
	});

	test("nothing to read opens no connection", async () => {
		expect((await readLifeFacts(session(), [])).size).toBe(0);
		expect(seen.connects).toBe(0);
	});
});

describe("readLifeFacts in the dev mailbox", () => {
	test("reads the stored mail without a mail server", async () => {
		const { devAllMessages } = await import("@/lib/mail/dev-store");
		const { toEnvelopeRow } = await import("@/lib/mail/envelope-row");
		const flight = devAllMessages().find((m) => m.subject.startsWith("Your booking is confirmed"))!;
		const facts = await readLifeFacts(makeSession(), [toEnvelopeRow(flight, "inbox")]);
		expect(facts.get(`inbox:${flight.uid}`)).toMatchObject([{ kind: "flight", flight: "NW 417", from: "LHR", to: "JFK", confirmation: "K7RQ2M" }]);
		expect(seen.connects).toBe(0);
	});

	test("a mail the dev mailbox no longer has is left out", async () => {
		const facts = await readLifeFacts(makeSession(), [row(999_999)]);
		expect(facts.size).toBe(0);
	});
});
