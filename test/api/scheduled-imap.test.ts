import { afterAll, beforeEach, describe, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import path from "node:path";
import type { ComposeDraft } from "@/lib/mail/types";
import type { ScheduledList } from "@/lib/scheduled/types";
import type { MailSession } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { makeSession, signIn } from "../helpers/session";
import { call, readJson, req } from "../helpers/request";
import { openTestDb } from "../helpers/local-db";

const local = openTestDb();

type SmtpError = Error & { code?: string; responseCode?: number };
const smtpError = (code: string, responseCode?: number): SmtpError => Object.assign(new Error(`smtp ${code}`), { code, responseCode });
const never = () => new Promise<never>(() => {});

const sends: { from: string; to: string[]; raw: string }[] = [];
const appends: { mailbox: string; raw: string; flags: string[] }[] = [];
const flagged: string[] = [];
let verifyFails: SmtpError | null = null;
let sendFails: SmtpError | null = null;
let sendHangs = false;
let appendHangs = false;
let copyHangs = false;
let savesSentCopy = false;
let inSent: (messageId: string) => boolean = () => false;
let searchFails = false;
let draftsFolder: string | null = "Drafts";
let duringVerify: (() => Promise<unknown>) | null = null;
let sendSteps: (() => unknown)[] = [];

const imap = path.resolve(import.meta.dir, "../../lib/mail/imap.ts");
const realImap = await import(imap);
mock.module(imap, () => ({
	...realImap,
	resolveSpecial: async (_s: unknown, role: string) => (role === "\\Drafts" ? draftsFolder : role === "\\Sent" ? "Sent" : "INBOX"),
	appendRaw: async (_s: unknown, mailbox: string, raw: Buffer, flags: string[]) => {
		if (appendHangs) {
			copyHangs = true;
			return never();
		}
		appends.push({ mailbox, raw: raw.toString(), flags });
		return { uid: String(900 + appends.length) };
	},
	findUidByMessageId: async (_s: unknown, folder: string, messageId: string) => {
		if (searchFails) throw new Error("imap down");
		if (folder === "Sent") return inSent(messageId) ? "7" : null;
		return null;
	},
	setFlags: async (_s: unknown, folder: string, uids: string[], changes: { add?: string[] }) => {
		flagged.push(`${folder} ${uids.join(",")} ${changes.add?.join(",")}`);
	},
	deleteMessages: async () => {},
}));

const smtp = path.resolve(import.meta.dir, "../../lib/mail/smtp.ts");
const realSmtp = await import(smtp);
mock.module(smtp, () => ({
	...realSmtp,
	verifySmtp: async () => {
		if (verifyFails) throw verifyFails;
		const step = duringVerify;
		duringVerify = null;
		await step?.();
	},
	sendRaw: async (session: MailSession, raw: Buffer, envelope: { from: string; to: string[] }) => {
		if (sendFails) throw sendFails;
		sends.push({ from: session.email, to: envelope.to, raw: raw.toString() });
		await sendSteps.shift()?.();
		if (sendHangs) return never();
		return "<accepted@server>";
	},
	serverSavesSentCopy: () => savesSentCopy,
}));

const { GET, POST, PATCH, DELETE } = await import("@/app/api/scheduled/route");
const { scheduleSendAction } = await import("@/lib/actions/scheduled");
const { withDb } = await import("@/lib/db");
const { scheduledSends } = await import("@/lib/db/schema");
const { CLAIM_STALE_MS, LATE_SEND_MS, RETRY_MS } = await import("@/lib/scheduled/when");

type Ok<T> = { ok: true; data: T };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const start = new Date("2026-12-18T10:00:00Z");
const at = (ms: number) => new Date(start.getTime() + ms).toISOString();
const clock = (ms: number) => setSystemTime(new Date(start.getTime() + ms));
let me: MailSession;

const letter = (over: Partial<ComposeDraft> = {}): ComposeDraft => ({
	to: "ada@example.com",
	bcc: "quiet@example.com",
	subject: "Board notes",
	text: "Notes attached.",
	...over,
});

async function schedule(draft: ComposeDraft = letter(), sendAt = at(HOUR), session = me) {
	const res = await scheduleSendAction(sessionKey(signIn(session)), { draft, sendAt, mode: "new" });
	if (!res.ok) throw new Error(res.error);
	return res.data;
}

const list = async (session = me) => (await readJson<Ok<ScheduledList>>(await call(GET, req("/api/scheduled", { session })))).data;
const run = async (session = me) =>
	(await readJson<Ok<ScheduledList>>(await call(POST, req("/api/scheduled", { method: "POST", session })))).data;
const patch = (json: unknown, session = me) => call(PATCH, req("/api/scheduled", { method: "PATCH", json, session }));
const remove = (id: string, session = me) => call(DELETE, req(`/api/scheduled?id=${id}`, { method: "DELETE", session }));
const header = (raw: string, name: string) => new RegExp(`^${name}: (.*)$`, "mi").exec(raw)?.[1]?.trim();
const statuses = async () => (await withDb((db) => db.select().from(scheduledSends))).map((r) => [r.status, r.problem]);

async function stopsAt(count: number, status: "sending" | "sent", stuck = () => sends.length >= count) {
	const rows = [[status, null]];
	const deadline = Bun.nanoseconds() + 4e9;
	while (Bun.nanoseconds() < deadline && !(stuck() && Bun.deepEquals(await statuses(), rows))) await Bun.sleep(5);
	expect(sends).toHaveLength(count);
	expect(await statuses()).toEqual(rows);
}

beforeEach(async () => {
	clock(0);
	process.env.RAVEN_DESKTOP_BUILD = "1";
	sends.length = 0;
	appends.length = 0;
	flagged.length = 0;
	verifyFails = null;
	sendFails = null;
	sendHangs = false;
	appendHangs = false;
	copyHangs = false;
	savesSentCopy = false;
	searchFails = false;
	inSent = () => false;
	draftsFolder = "Drafts";
	duringVerify = null;
	sendSteps = [];
	me = makeSession({ dev: false });
	await withDb((db) => db.delete(scheduledSends));
});

afterAll(async () => {
	setSystemTime();
	await local.close();
});

describe("a scheduled mail over SMTP and IMAP", () => {
	test("goes from the mailbox it was written in, once, dated at the send, and is saved to Sent once", async () => {
		const view = await schedule(letter({ inReplyTo: "<orig@example.com>", references: ["<orig@example.com>"], source: { folder: "INBOX", uid: "12" } }));
		expect(sends).toHaveLength(0);
		clock(HOUR + 3 * MINUTE);
		const done = await run();
		expect(done.sent).toEqual([{ subject: "Board notes", to: "ada@example.com", lateMs: 3 * MINUTE }]);
		expect(done.items).toEqual([]);

		expect(sends).toHaveLength(1);
		const [sent] = sends;
		expect(sent!.from).toBe(me.email);
		expect(sent!.to.sort()).toEqual(["ada@example.com", "quiet@example.com"]);
		expect(header(sent!.raw, "Message-ID")).toBe(view.messageId);
		expect(new Date(header(sent!.raw, "Date")!).toISOString()).toBe(at(HOUR + 3 * MINUTE));
		expect(header(sent!.raw, "In-Reply-To")).toBe("<orig@example.com>");
		expect(header(sent!.raw, "References")).toBe("<orig@example.com>");
		expect(sent!.raw).not.toMatch(/^Bcc:/im);

		expect(appends).toEqual([{ mailbox: "Sent", raw: sent!.raw, flags: ["\\Seen"] }]);
		expect(flagged).toEqual(["INBOX 12 \\Answered"]);
		expect(await statuses()).toEqual([]);

		await run();
		expect(sends).toHaveLength(1);
		expect(appends).toHaveLength(1);
	});

	test("a server that keeps its own Sent copy gets no second one", async () => {
		savesSentCopy = true;
		await schedule();
		clock(HOUR);
		await run();
		expect(sends).toHaveLength(1);
		expect(appends).toEqual([]);
	});

	test("another signed-in mailbox never sends it", async () => {
		await schedule();
		const other = makeSession({ dev: false });
		clock(HOUR);
		expect((await run(other)).sent).toEqual([]);
		expect(sends).toHaveLength(0);
		await run();
		expect(sends.map((s) => s.from)).toEqual([me.email]);
	});
});

describe("the mail server can't be reached", () => {
	test("nothing is handed over; it waits, tries again two minutes later, and goes when the server is back", async () => {
		await schedule();
		verifyFails = smtpError("ECONNECTION");
		clock(HOUR);
		const first = await run();
		expect(first.sent).toEqual([]);
		expect(first.items[0]).toMatchObject({ state: "waiting", problem: "offline" });

		verifyFails = null;
		clock(HOUR + RETRY_MS - 1000);
		expect((await run()).sent).toEqual([]);
		expect(sends).toHaveLength(0);

		clock(HOUR + RETRY_MS);
		expect((await run()).sent).toHaveLength(1);
		expect(sends).toHaveLength(1);
	});

	test("still down an hour after its time: it is held as late and never goes on its own", async () => {
		const view = await schedule();
		verifyFails = smtpError("ETIMEDOUT");
		clock(HOUR);
		await run();
		verifyFails = null;
		clock(HOUR + LATE_SEND_MS + MINUTE);
		const after = await run();
		expect(after.items).toEqual([{ ...view, state: "late", problem: "offline" }]);
		expect(sends).toHaveLength(0);
	});
});

describe("a new time is set after the timer saw the mail was due, before it took it", () => {
	test("the timer leaves it alone, and it goes once at the new time", async () => {
		const view = await schedule();
		clock(HOUR);
		duringVerify = () => patch({ id: view.id, action: "reschedule", sendAt: at(3 * HOUR) });
		const after = await run();
		expect(sends).toEqual([]);
		expect(after.sent).toEqual([]);
		expect(after.items[0]).toMatchObject({ state: "waiting", dueAt: at(3 * HOUR) });
		clock(3 * HOUR);
		expect((await run()).sent).toHaveLength(1);
		expect(sends).toHaveLength(1);
	});
});

describe("the mail server says no", () => {
	test("a rejected password holds it; it is never retried on its own, and goes when asked after a fix", async () => {
		const view = await schedule();
		verifyFails = smtpError("EAUTH", 535);
		clock(HOUR);
		expect((await run()).items[0]).toMatchObject({ state: "held", problem: "sign-in" });
		verifyFails = null;
		clock(HOUR + 10 * MINUTE);
		await run();
		expect(sends).toHaveLength(0);

		const res = await readJson<Ok<{ kind: string }>>(await patch({ id: view.id, action: "send" }));
		expect(res.data.kind).toBe("sent");
		expect(sends).toHaveLength(1);
	});

	test.each([
		["refused recipients (550)", smtpError("EENVELOPE", 550), "held", "refused"],
		["a refused message (552)", smtpError("EMESSAGE", 552), "held", "refused"],
		["a rejected password at send", smtpError("EAUTH", 535), "held", "sign-in"],
		["a try-later answer (451)", smtpError("EENVELOPE", 451), "waiting", "offline"],
		["a name that doesn't resolve", smtpError("EDNS"), "waiting", "offline"],
	])("%s: not sent, and the row says why", async (_label, error, state, problem) => {
		await schedule();
		sendFails = error;
		clock(HOUR);
		const after = await run();
		expect(after.sent).toEqual([]);
		expect(after.items[0]).toMatchObject({ state, problem });
		expect(appends).toEqual([]);
	});

	test.each([
		["the line dropped with no answer", smtpError("ESOCKET")],
		["a timeout with no answer", smtpError("ETIMEDOUT")],
		["an error Raven doesn't know", new Error("boom") as SmtpError],
	])("%s: it may have gone, so it is held and never sent again on its own", async (_label, error) => {
		const view = await schedule();
		sendFails = error;
		clock(HOUR);
		expect((await run()).items[0]).toMatchObject({ state: "held", problem: "unsure" });
		sendFails = null;
		for (const later of [RETRY_MS, 10 * MINUTE, 2 * HOUR]) {
			clock(HOUR + later);
			await run();
		}
		expect(sends).toHaveLength(0);

		const res = await readJson<Ok<{ kind: string }>>(await patch({ id: view.id, action: "send" }));
		expect(res.data.kind).toBe("sent");
		expect(sends).toHaveLength(1);
		expect(header(sends[0]!.raw, "Message-ID")).toBe(view.messageId);
	});
});

describe("Raven stops between the server taking the mail and Raven writing that down", () => {
	async function crashMidSend() {
		const view = await schedule();
		sendHangs = true;
		clock(HOUR);
		void run();
		await stopsAt(1, "sending");
		sendHangs = false;
		return view;
	}

	test("before five minutes pass, the claim is left alone", async () => {
		await crashMidSend();
		clock(HOUR + CLAIM_STALE_MS - 1000);
		const after = await run();
		expect(after.items[0]!.state).toBe("sending");
		expect(sends).toHaveLength(1);
	});

	test("found in Sent afterwards: it counts as sent and is never sent again", async () => {
		const view = await crashMidSend();
		savesSentCopy = true;
		inSent = (messageId) => messageId === view.messageId;
		clock(HOUR + CLAIM_STALE_MS);
		const after = await run();
		expect(after.sent).toEqual([{ subject: "Board notes", to: "ada@example.com", lateMs: 0 }]);
		expect(after.items).toEqual([]);
		expect(sends).toHaveLength(1);
		expect(appends).toEqual([]);
	});

	test("not found in Sent: it is held as maybe sent, and no later run sends it", async () => {
		await crashMidSend();
		clock(HOUR + CLAIM_STALE_MS);
		expect((await run()).items[0]).toMatchObject({ state: "held", problem: "unsure" });
		for (const later of [10 * MINUTE, 30 * MINUTE, 3 * HOUR]) {
			clock(HOUR + later);
			await run();
		}
		expect(sends).toHaveLength(1);
		expect(await statuses()).toEqual([["held", "unsure"]]);
	});

	test("Sent can't be checked right now: nothing is decided, and nothing is sent", async () => {
		await crashMidSend();
		searchFails = true;
		clock(HOUR + CLAIM_STALE_MS);
		expect((await run()).items[0]!.state).toBe("sending");
		expect(sends).toHaveLength(1);
		searchFails = false;
		expect((await run()).items[0]).toMatchObject({ state: "held", problem: "unsure" });
	});

	test("the clock moved back after the claim: the old claim still counts as stale", async () => {
		await crashMidSend();
		clock(-2 * HOUR);
		expect((await run()).items[0]).toMatchObject({ state: "held", problem: "unsure" });
		expect(sends).toHaveLength(1);
	});

	test("a slow send earlier in the same run does not make the next claim look old", async () => {
		await schedule(letter({ subject: "Big files" }));
		await schedule(letter({ subject: "Second" }));
		clock(HOUR);
		sendSteps = [() => clock(HOUR + CLAIM_STALE_MS + MINUTE), never];
		void run();
		await stopsAt(2, "sending");
		const during = await run();
		expect(during.items).toHaveLength(1);
		expect(during.items[0]).toMatchObject({ state: "sending", problem: null });
		expect(sends).toHaveLength(2);
		clock(HOUR + 2 * CLAIM_STALE_MS + MINUTE);
		expect((await run()).items[0]).toMatchObject({ state: "held", problem: "unsure" });
		expect(sends).toHaveLength(2);
	});

	test("the mail can't be pulled back to Drafts, deleted or moved while it is being sent", async () => {
		const view = await crashMidSend();
		expect((await remove(view.id)).status).toBe(404);
		expect(await statuses()).toEqual([["sending", null]]);
		expect((await patch({ id: view.id, action: "to-drafts" })).status).toBe(404);
		expect((await patch({ id: view.id, action: "reschedule", sendAt: at(5 * HOUR) })).status).toBe(404);
		expect((await patch({ id: view.id, action: "send" })).status).toBe(404);
		expect(appends).toEqual([]);
		expect(sends).toHaveLength(1);
	});
});

describe("Raven stops after writing down the send, before the Sent copy is saved", () => {
	async function crashBeforeSentCopy() {
		const view = await schedule();
		appendHangs = true;
		clock(HOUR);
		void run();
		await stopsAt(1, "sent", () => copyHangs);
		appendHangs = false;
		return view;
	}

	test("the next run saves the Sent copy once, with the same Message-ID and the real send time", async () => {
		const view = await crashBeforeSentCopy();
		clock(HOUR + CLAIM_STALE_MS);
		const after = await run();
		expect(after.items).toEqual([]);
		expect(after.sent).toHaveLength(1);
		expect(sends).toHaveLength(1);
		expect(appends).toHaveLength(1);
		expect(appends[0]!.mailbox).toBe("Sent");
		expect(header(appends[0]!.raw, "Message-ID")).toBe(view.messageId);
		expect(new Date(header(appends[0]!.raw, "Date")!).toISOString()).toBe(at(HOUR));
		expect(appends[0]!.raw).not.toMatch(/^Bcc:/im);
		await run();
		expect(appends).toHaveLength(1);
	});

	test("a copy that is already there is not saved again", async () => {
		const view = await crashBeforeSentCopy();
		inSent = (messageId) => messageId === view.messageId;
		clock(HOUR + CLAIM_STALE_MS);
		expect((await run()).items).toEqual([]);
		expect(appends).toEqual([]);
		expect(sends).toHaveLength(1);
	});
});

describe("back to Drafts on a real server", () => {
	test("the draft keeps its Bcc, and the row goes only after the copy is saved", async () => {
		const view = await schedule();
		const res = await readJson<Ok<{ draftUid: string }>>(await patch({ id: view.id, action: "to-drafts" }));
		expect(res.data.draftUid).toBe("901");
		expect(appends).toHaveLength(1);
		expect(appends[0]).toMatchObject({ mailbox: "Drafts", flags: ["\\Draft", "\\Seen"] });
		expect(appends[0]!.raw).toMatch(/^Bcc: quiet@example\.com/im);
		expect((await list()).items).toEqual([]);
	});

	test("no Drafts folder: it stays scheduled", async () => {
		const view = await schedule();
		draftsFolder = null;
		const res = await patch({ id: view.id, action: "to-drafts" });
		expect(res.status).toBeGreaterThanOrEqual(400);
		expect((await readJson<{ error: string; hint: string }>(res)).hint).toBe("The message is still scheduled.");
		expect((await list()).items).toHaveLength(1);
	});
});

describe("what is written down", () => {
	test("no log line carries the subject, a recipient or the mailbox, on any path", async () => {
		const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => spyOn(console, level).mockImplementation(() => {}));
		try {
			await schedule();
			verifyFails = smtpError("ECONNECTION");
			clock(HOUR);
			await run();
			verifyFails = null;
			sendFails = smtpError("ESOCKET");
			clock(HOUR + RETRY_MS);
			await run();
			sendFails = null;
			const view = await schedule(letter({ subject: "Second secret" }), at(2 * HOUR));
			clock(2 * HOUR);
			await run();
			await patch({ id: view.id, action: "send" });
			const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
			for (const secret of ["Board notes", "Second secret", "ada@example.com", "quiet@example.com", me.email]) {
				expect(written).not.toContain(secret);
			}
		} finally {
			for (const spy of spies) spy.mockRestore();
		}
	});
});
