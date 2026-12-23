import { beforeEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";
import type { AndroidNotice } from "@/lib/android/notice";
import { HOME_TABS } from "@/lib/mail/split-inbox";
import type { MailSummary } from "@/lib/mail/types";
import { call, readJson, req } from "../helpers/request";
import { makeSession } from "../helpers/session";

const asked: { since: number | null; previews?: boolean }[] = [];
let answer: { arrivals: MailSummary[]; watermark: number | null } | Error = { arrivals: [], watermark: null };

const imap = path.resolve(import.meta.dir, "../../lib/mail/imap.ts");
const realImap = await import(imap);
mock.module(imap, () => ({
	...realImap,
	listArrivals: async (_session: unknown, since: number | null, opts: { previews?: boolean } = {}) => {
		asked.push({ since, previews: opts.previews });
		if (answer instanceof Error) throw answer;
		return answer;
	},
}));
const { GET } = await import("@/app/api/mail/arrivals/route");

const mail = (uid: string, over: Partial<MailSummary> = {}): MailSummary => ({
	uid,
	folder: "INBOX",
	subject: "Lunch",
	from: { name: "Ada", address: "ada@x.example" },
	to: [],
	preview: "",
	date: "2026-12-22T10:00:00.000Z",
	flags: { seen: false, flagged: false, answered: false, draft: false },
	hasAttachments: false,
	...over,
});

const check = (query: string, session = makeSession({ dev: false })) => call(GET, req(`/api/mail/arrivals${query}`, { session }));
const data = async (query: string) => (await readJson<{ data: { watermark: string | null; notice: AndroidNotice | null } }>(await check(query))).data;

beforeEach(() => {
	asked.length = 0;
	answer = { arrivals: [], watermark: null };
});

describe("GET /api/mail/arrivals over IMAP", () => {
	test("text previews are read only when some kinds of mail are switched off", async () => {
		await data("?since=9");
		await data(`?since=9&kinds=${HOME_TABS.join(",")}`);
		await data("?since=9&kinds=");
		await data("?since=9&kinds=important");
		expect(asked.map((a) => a.previews)).toEqual([false, false, false, true]);
	});

	test("a preview can still decide the kind of a new mail", async () => {
		answer = { arrivals: [mail("12", { preview: "Unsubscribe from these offers" }), mail("11")], watermark: 12 };
		expect((await data("?since=9&kinds=important")).notice?.uids).toEqual(["11"]);
		expect((await data("?since=9")).notice?.uids).toEqual(["12", "11"]);
	});

	test("the first check asks without a starting point, and a mailbox without mail has none yet", async () => {
		expect(await data("")).toEqual({ watermark: null, notice: null });
		expect(asked).toEqual([{ since: null, previews: false }]);
	});

	test("a mail server that fails is an error, so the phone keeps its starting point", async () => {
		answer = new Error("Connection closed");
		expect((await check("?since=9")).status).toBe(502);
	});

	test("one mailbox gets twelve checks a minute, and another one is not held back by it", async () => {
		const busy = makeSession({ dev: false });
		const statuses: number[] = [];
		for (let i = 0; i < 13; i++) statuses.push((await check("?since=9", busy)).status);
		expect(statuses).toEqual([...Array(12).fill(200), 429]);
		expect(asked).toHaveLength(12);
		expect((await check("?since=9")).status).toBe(200);
	});
});
