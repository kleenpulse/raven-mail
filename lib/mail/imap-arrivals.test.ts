import { beforeEach, describe, expect, mock, test } from "bun:test";
import { makeSession } from "@/test/helpers/session";

type Mail = { uid: number; seen?: boolean; from?: string; subject?: string };

let inbox: Mail[] = [];
let uidNext: number | undefined;
let lands: Mail | null = null;
const fetches: { range: unknown; query: Record<string, unknown> }[] = [];
let logins = 0;

const TEXT = { part: "1", type: "text/plain", parameters: { charset: "utf-8" } };

class FakeImapFlow {
	on() {}
	usable = true;
	mailbox: { path: string; uidValidity: bigint; exists: number; uidNext?: number } | false = false;
	async connect() {
		logins += 1;
	}
	async getMailboxLock(path: string) {
		this.mailbox = { path, uidValidity: BigInt(1), exists: inbox.length, uidNext };
		return { release() {} };
	}
	async fetchAll(range: string | number[], query: Record<string, unknown>) {
		fetches.push({ range, query });
		if (Array.isArray(range)) {
			return range.map((uid) => ({ uid, bodyParts: new Map([["1", Buffer.from("Unsubscribe here")]]), binaryParts: new Map([["1", true]]) }));
		}
		if (lands) inbox = [...inbox, lands];
		lands = null;
		const [first, last] = range.split(":").map(Number);
		return inbox.slice(first! - 1, last).map((mail) => ({
			uid: mail.uid,
			flags: new Set(mail.seen ? ["\\Seen"] : []),
			internalDate: new Date("2026-12-22T10:00:00Z"),
			envelope: { subject: mail.subject ?? `Mail ${mail.uid}`, from: [{ name: "Ada", address: mail.from ?? "ada@x.example" }] },
			bodyStructure: TEXT,
		}));
	}
	async logout() {}
	close() {}
}

mock.module("imapflow", () => ({ ImapFlow: FakeImapFlow }));
const { listArrivals } = await import("@/lib/mail/imap");

const look = (since: number | null, opts?: { limit?: number; previews?: boolean }) => listArrivals(makeSession({ dev: false }), since, opts);

beforeEach(() => {
	inbox = [{ uid: 5, seen: true }, { uid: 8 }, { uid: 9, seen: true }];
	uidNext = 10;
	lands = null;
	fetches.length = 0;
	logins = 0;
});

describe("a quiet check", () => {
	test("reads no message at all when nothing came in", async () => {
		expect(await look(9)).toEqual({ arrivals: [], watermark: 9 });
		expect(logins).toBe(1);
		expect(fetches).toEqual([]);
	});

	test("the first check only learns where the Inbox stands", async () => {
		expect(await look(null)).toEqual({ arrivals: [], watermark: 9 });
		expect(fetches.map((f) => f.range)).toEqual(["1:3"]);
	});

	test("stays quiet after the newest mail was moved away", async () => {
		inbox = [{ uid: 5, seen: true }];
		const first = await look(5);
		expect(first).toEqual({ arrivals: [], watermark: 9 });
		fetches.length = 0;
		expect(await look(first.watermark)).toEqual({ arrivals: [], watermark: 9 });
		expect(fetches).toEqual([]);
	});

	test("a renumbered Inbox starts over instead of going silent, with mail in it or without", async () => {
		expect(await look(900)).toEqual({ arrivals: [], watermark: 9 });
		inbox = [];
		expect(await look(900)).toEqual({ arrivals: [], watermark: 9 });
	});
});

describe("new mail", () => {
	test("unread mail above the mark comes back newest first", async () => {
		inbox.push({ uid: 10 }, { uid: 11, seen: true }, { uid: 12 });
		uidNext = 13;
		const { arrivals, watermark } = await look(9);
		expect(arrivals.map((m) => m.uid)).toEqual(["12", "10"]);
		expect(watermark).toBe(12);
	});

	test("the first mail in an empty Inbox is announced", async () => {
		inbox = [];
		const empty = await look(null);
		expect(empty).toEqual({ arrivals: [], watermark: 9 });
		inbox = [{ uid: 10 }];
		uidNext = 11;
		expect((await look(empty.watermark)).arrivals.map((m) => m.uid)).toEqual(["10"]);
	});

	test("mail that lands during the check is announced once", async () => {
		inbox.push({ uid: 10 });
		uidNext = 11;
		lands = { uid: 11 };
		const first = await look(9);
		expect(first.arrivals.map((m) => m.uid)).toEqual(["10"]);
		expect(first.watermark).toBe(10);
		uidNext = 12;
		const second = await look(first.watermark);
		expect(second.arrivals.map((m) => m.uid)).toEqual(["11"]);
		expect((await look(second.watermark)).arrivals).toEqual([]);
	});

	test("only the newest rows are read, however much came in", async () => {
		inbox = Array.from({ length: 300 }, (_, i) => ({ uid: i + 1 }));
		uidNext = 301;
		const { arrivals, watermark } = await look(100, { limit: 10 });
		expect(arrivals).toHaveLength(10);
		expect(fetches.map((f) => f.range)).toEqual(["291:300"]);
		expect(watermark).toBe(300);
	});
});

describe("text previews", () => {
	test("are skipped when the caller doesn't sort mail by kind", async () => {
		inbox.push({ uid: 10 });
		uidNext = 11;
		const { arrivals } = await look(9, { previews: false });
		expect(arrivals.map((m) => m.preview)).toEqual([""]);
		expect(fetches).toHaveLength(1);
	});

	test("are read for the new mail only", async () => {
		inbox.push({ uid: 10 });
		uidNext = 11;
		const { arrivals } = await look(9, { previews: true });
		expect(arrivals.map((m) => m.preview)).toEqual(["Unsubscribe here"]);
		expect(fetches.map((f) => f.range)).toEqual(["1:4", [10]]);
	});
});

describe("a server that always gives a next message number that is too low", () => {
	test.each([1, 5])("still has its new mail announced when it says %d", async (stuck) => {
		uidNext = stuck;
		expect(await look(null)).toEqual({ arrivals: [], watermark: 9 });
		for (const uid of [10, 11]) {
			inbox.push({ uid });
			const { arrivals, watermark } = await look(uid - 1);
			expect(arrivals.map((m) => m.uid)).toEqual([String(uid)]);
			expect(watermark).toBe(uid);
		}
	});
});

describe("a server that doesn't say what the next message number is", () => {
	beforeEach(() => {
		uidNext = undefined;
	});

	test("is still read the long way", async () => {
		expect(await look(null)).toEqual({ arrivals: [], watermark: 9 });
		expect((await look(5)).arrivals.map((m) => m.uid)).toEqual(["8"]);
		expect(await look(9)).toEqual({ arrivals: [], watermark: 9 });
	});

	test("an empty Inbox keeps the mark it had", async () => {
		inbox = [];
		expect(await look(null)).toEqual({ arrivals: [], watermark: null });
		expect(await look(7)).toEqual({ arrivals: [], watermark: 7 });
	});
});

test("a mailbox that never had mail has no mark yet", async () => {
	inbox = [];
	uidNext = 1;
	expect(await look(null)).toEqual({ arrivals: [], watermark: null });
});
