import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";
import type { AndroidNotice } from "@/lib/android/notice";
import { devListMessages } from "@/lib/mail/dev-store";
import { sessionKey } from "@/lib/server/session-key";
import { makeSession } from "../helpers/session";
import { call, readJson, req } from "../helpers/request";

type Row = { id: string; accountKey: string; kind: string; fingerprint: string; sealed: string; createdAt: Date };
let rows: Row[] = [];
let dbDown = false;

mock.module(path.resolve(import.meta.dir, "../../lib/blocks/repo.ts"), () => ({
	listBlocks: async (key: string) => {
		if (dbDown) {
			const { IntegrationError } = await import("@/lib/integrations/errors");
			throw new IntegrationError("db_unavailable");
		}
		return rows.filter((r) => r.accountKey === key);
	},
	countBlocks: async (key: string) => rows.filter((r) => r.accountKey === key).length,
	insertBlock: async (v: Omit<Row, "createdAt">) => {
		const row = { ...v, createdAt: new Date("2026-12-21T12:00:00Z") };
		rows.push(row);
		return row;
	},
	deleteBlock: async () => undefined,
}));

const { GET } = await import("@/app/api/mail/arrivals/route");
const { addBlock } = await import("@/lib/blocks/service");

type Data = { watermark: string | null; notice: AndroidNotice | null };
type Ok = { ok: true; data: Data };
type Err = { ok: false; error: string; code: string };

const inbox = devListMessages("INBOX", { limit: 10 }).messages;
const top = Math.max(...inbox.map((m) => Number(m.uid)));
const floor = Math.min(...inbox.map((m) => Number(m.uid))) - 1;
const unread = inbox.filter((m) => !m.flags.seen).sort((a, b) => Number(b.uid) - Number(a.uid));

const check = (query: string, session = makeSession()) => call(GET, req(`/api/mail/arrivals${query}`, { session }));
const data = async (query: string, session = makeSession()) => {
	const res = await check(query, session);
	expect(res.status).toBe(200);
	return (await readJson<Ok>(res)).data;
};

beforeEach(() => {
	rows = [];
	dbDown = false;
});

afterEach(() => {
	delete process.env.DATABASE_URL;
});

describe("GET /api/mail/arrivals", () => {
	test("the dev mailbox has unread mail to announce", () => {
		expect(unread.length).toBeGreaterThan(0);
	});

	test("the first check only learns where the Inbox stands", async () => {
		expect(await data("")).toEqual({ watermark: String(top), notice: null });
	});

	test("nothing above the last seen message means no notice", async () => {
		expect(await data(`?since=${top}`)).toEqual({ watermark: String(top), notice: null });
	});

	test("unread mail above the last seen message comes back as one ready notice", async () => {
		const session = makeSession();
		const { watermark, notice } = await data(`?since=${floor}`, session);
		expect(watermark).toBe(String(top));
		expect(notice!.uids).toEqual(unread.map((m) => m.uid));
		expect(notice!.account).toBe(sessionKey(session));
		expect(notice!.tag).toBe(`raven:${sessionKey(session)}:${unread[0]!.uid}`);
		expect(notice!.body).not.toContain(session.email);
	});

	test("with several mailboxes on the phone the notice names its mailbox", async () => {
		const session = makeSession();
		const { notice } = await data(`?since=${floor}&named=1`, session);
		expect(notice!.body.split("\n").at(-1)).toBe(session.email);
	});

	test("a blocked sender is never announced", async () => {
		process.env.DATABASE_URL = "postgres://test.invalid/raven";
		const session = makeSession();
		const blocked = unread[0]!.from.address;
		await addBlock(session, "address", blocked);
		const { watermark, notice } = await data(`?since=${floor}`, session);
		expect(watermark).toBe(String(top));
		const kept = unread.filter((m) => m.from.address.toLowerCase() !== blocked.toLowerCase());
		expect(notice?.uids ?? []).toEqual(kept.map((m) => m.uid));
	});

	test("when the block list can't be read, nothing is announced and the phone asks again later", async () => {
		process.env.DATABASE_URL = "postgres://test.invalid/raven";
		dbDown = true;
		const res = await check(`?since=${floor}`);
		expect(res.status).toBe(503);
		expect((await readJson<Err>(res)).code).toBe("db_unavailable");
	});

	test("only the kinds of mail the user asked for are announced", async () => {
		const none = await data(`?since=${floor}&kinds=`);
		expect(none).toEqual({ watermark: String(top), notice: null });
		const res = await check(`?since=${floor}&kinds=important,nonsense`);
		expect(res.status).toBe(400);
	});

	test("needs a session and a well-formed message id", async () => {
		expect((await call(GET, req("/api/mail/arrivals", { session: null }))).status).toBe(401);
		expect((await check("?since=abc")).status).toBe(400);
	});
});
