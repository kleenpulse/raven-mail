import { afterAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { ComposeDraft } from "@/lib/mail/types";
import type { ScheduledList, ScheduledView } from "@/lib/scheduled/types";
import type { MailSession } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { makeSession, signIn } from "../helpers/session";
import { call, readJson, req } from "../helpers/request";
import { openTestDb } from "../helpers/local-db";

const local = openTestDb();

const { GET, POST, PATCH, DELETE } = await import("@/app/api/scheduled/route");
const { scheduleSendAction } = await import("@/lib/actions/scheduled");
const { saveDraftAction } = await import("@/lib/actions/mail");
const { withDb } = await import("@/lib/db");
const { followUps, scheduledSends } = await import("@/lib/db/schema");
const { devAllMessages, devGetAttachment } = await import("@/lib/mail/dev-store");
const { SCHEDULED_LIMIT } = await import("@/lib/scheduled/types");
const { LATE_SEND_MS } = await import("@/lib/scheduled/when");

type Ok<T> = { ok: true; data: T };
type Err = { ok: false; error: string; code?: string; hint?: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const start = new Date("2026-12-18T10:00:00Z");
const at = (ms: number) => new Date(start.getTime() + ms).toISOString();
let me: MailSession;
let n = 0;

function mail(over: Partial<ComposeDraft> = {}): ComposeDraft {
	n += 1;
	return { to: "ada@example.com", subject: `Plan ${n} ${crypto.randomUUID()}`, text: "See you there.", ...over };
}

async function schedule(draft: ComposeDraft, sendAt: string, extra: { draftUid?: string; mode?: string; session?: MailSession } = {}) {
	const session = extra.session ?? me;
	const res = await scheduleSendAction(sessionKey(signIn(session)), { id: crypto.randomUUID(), draft, sendAt, mode: extra.mode ?? "new", draftUid: extra.draftUid });
	if (!res.ok) throw new Error(res.error);
	return res.data;
}

const list = async (session = me) => (await readJson<Ok<ScheduledList>>(await call(GET, req("/api/scheduled", { session })))).data;
const run = async (session = me) =>
	(await readJson<Ok<ScheduledList>>(await call(POST, req("/api/scheduled", { method: "POST", session })))).data;
const patch = (json: unknown, session = me) => call(PATCH, req("/api/scheduled", { method: "PATCH", json, session }));
const remove = (id: string, session = me) => call(DELETE, req(`/api/scheduled?id=${id}`, { method: "DELETE", session }));
const inFolder = (folder: string, subject: string) => devAllMessages().filter((m) => m.folder === folder && m.subject === subject);
const rawRows = () => withDb((db) => db.select().from(scheduledSends));

beforeEach(async () => {
	setSystemTime(start);
	process.env.RAVEN_DESKTOP_BUILD = "1";
	me = makeSession();
	await withDb(async (db) => {
		await db.delete(scheduledSends);
		await db.delete(followUps);
	});
});

afterAll(async () => {
	setSystemTime();
	await local.close();
});

describe("scheduling", () => {
	test("the mail waits sealed in the database, and its Drafts copy goes", async () => {
		const draft = mail({ bcc: "hidden@example.com", attachments: [{ filename: "notes.txt", contentType: "text/plain", contentBase64: btoa("secret notes") }] });
		const saved = await saveDraftAction(sessionKey(signIn(me)), { draft });
		const draftUid = saved.ok ? saved.data.uid : undefined;
		expect(inFolder("Drafts", draft.subject)).toHaveLength(1);

		const view = await schedule(draft, at(HOUR), { draftUid });
		expect(view).toMatchObject({ subject: draft.subject, to: "ada@example.com", files: 1, mode: "new", state: "waiting", problem: null, dueAt: at(HOUR) });
		expect(view.messageId).toMatch(/^<[0-9a-f-]{36}@dev\.local>$/);
		expect(inFolder("Drafts", draft.subject)).toHaveLength(0);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);

		const stored = JSON.stringify(await rawRows());
		for (const secret of [draft.subject, "ada@example.com", "hidden@example.com", "See you there", btoa("secret notes"), view.messageId]) {
			expect(stored).not.toContain(secret);
		}
		expect((await list()).items).toEqual([view]);
	});

	test.each([
		["a time in the past", -MINUTE],
		["this very moment", 0],
		["more than a year out", 366 * DAY],
	])("refuses %s", async (_label, ms) => {
		const res = await scheduleSendAction(sessionKey(signIn(me)), { id: crypto.randomUUID(), draft: mail(), sendAt: at(ms), mode: "new" });
		expect(res).toEqual({ ok: false, error: "Pick a time in the future, within a year. To send now, use Send." });
		expect(await rawRows()).toHaveLength(0);
	});

	test("refuses a time with no zone, a bad mode, a bad draft uid and no recipient", async () => {
		const account = sessionKey(signIn(me));
		expect((await scheduleSendAction(account, { id: crypto.randomUUID(), draft: mail(), sendAt: "2026-12-19T09:00:00", mode: "new" })).ok).toBe(false);
		expect((await scheduleSendAction(account, { id: crypto.randomUUID(), draft: mail(), sendAt: at(HOUR), mode: "later" })).ok).toBe(false);
		expect((await scheduleSendAction(account, { id: crypto.randomUUID(), draft: mail(), sendAt: at(HOUR), mode: "new", draftUid: "1:*" })).ok).toBe(false);
		expect(await scheduleSendAction(account, { id: crypto.randomUUID(), draft: mail({ to: " " }), sendAt: at(HOUR), mode: "new" })).toEqual({
			ok: false,
			error: "Add at least one recipient.",
		});
		expect(await rawRows()).toHaveLength(0);
	});

	test("stops at the limit, and says how to make room", async () => {
		for (let i = 0; i < SCHEDULED_LIMIT; i++) await schedule(mail(), at(HOUR + i * MINUTE));
		const res = await scheduleSendAction(sessionKey(signIn(me)), { id: crypto.randomUUID(), draft: mail(), sendAt: at(HOUR), mode: "new" });
		expect(res).toEqual({ ok: false, error: `You have ${SCHEDULED_LIMIT} scheduled messages. Send or cancel some first.` });
	});
});

describe("the same request twice", () => {
	const ask = (id: string, draft: ComposeDraft, session = me) =>
		scheduleSendAction(sessionKey(signIn(session)), { id, draft, sendAt: at(HOUR), mode: "new" });

	test("at once, and again later: one scheduled mail, the same answer", async () => {
		const id = crypto.randomUUID();
		const draft = mail();
		const both = await Promise.all([ask(id, draft), ask(id, draft)]);
		expect(await rawRows()).toHaveLength(1);
		expect(both[0]).toMatchObject({ ok: true, data: { id, subject: draft.subject } });
		expect(both[1]).toEqual(both[0]);
		expect(await ask(id, draft)).toEqual(both[0]);

		setSystemTime(new Date(start.getTime() + HOUR));
		expect((await run()).sent).toHaveLength(1);
		expect(inFolder("Sent", draft.subject)).toHaveLength(1);
	});

	test("the last free place taken by the first try is not a full list for the second", async () => {
		for (let i = 1; i < SCHEDULED_LIMIT; i++) await schedule(mail(), at(HOUR));
		const id = crypto.randomUUID();
		const draft = mail();
		expect((await ask(id, draft)).ok).toBe(true);
		expect((await ask(id, draft)).ok).toBe(true);
		expect((await ask(crypto.randomUUID(), mail())).ok).toBe(false);
	});

	test("an id that belongs to another mailbox shows nothing of its mail", async () => {
		const id = crypto.randomUUID();
		const theirs = mail();
		await ask(id, theirs, makeSession());
		const res = await ask(id, mail());
		expect(res.ok).toBe(false);
		expect(JSON.stringify(res)).not.toContain(theirs.subject);
		expect((await list()).items).toEqual([]);
	});

	test("refuses an id that is not a UUID", async () => {
		expect(await ask("1; drop", mail())).toEqual({ ok: false, error: "Invalid message id." });
	});
});

describe("the web build", () => {
	test("has no Send later: the action refuses and every route is a 404", async () => {
		const view = await schedule(mail(), at(HOUR));
		delete process.env.RAVEN_DESKTOP_BUILD;
		const res = await scheduleSendAction(sessionKey(signIn(me)), { id: crypto.randomUUID(), draft: mail(), sendAt: at(HOUR), mode: "new" });
		expect(res).toEqual({ ok: false, error: "Send later works in the Raven desktop app." });
		expect((await call(GET, req("/api/scheduled", { session: me }))).status).toBe(404);
		expect((await call(POST, req("/api/scheduled", { method: "POST", session: me }))).status).toBe(404);
		expect((await patch({ id: view.id, action: "send" })).status).toBe(404);
		expect((await remove(view.id)).status).toBe(404);
	});
});

describe("sending when the time comes", () => {
	test("nothing goes early; at the time it goes once, threaded, and the row is gone", async () => {
		const draft = mail({ inReplyTo: "<orig@example.com>", references: ["<root@example.com>", "<orig@example.com>"] });
		const view = await schedule(draft, at(HOUR), { mode: "reply" });

		setSystemTime(new Date(start.getTime() + HOUR - 1000));
		expect((await run()).sent).toEqual([]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);

		setSystemTime(new Date(start.getTime() + HOUR));
		const done = await run();
		expect(done.sent).toEqual([{ subject: draft.subject, to: "ada@example.com", lateMs: 0 }]);
		expect(done.items).toEqual([]);
		const [sent] = inFolder("Sent", draft.subject);
		expect(sent).toMatchObject({ messageId: view.messageId, inReplyTo: "<orig@example.com>", references: draft.references });
		expect(sent!.date).toBe(at(HOUR));

		expect((await run()).sent).toEqual([]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(1);
		expect(await rawRows()).toHaveLength(0);
	});

	test("two runs at the same moment send it once", async () => {
		const draft = mail();
		await schedule(draft, at(HOUR));
		setSystemTime(new Date(start.getTime() + HOUR + MINUTE));
		const both = await Promise.all([run(), run(), run()]);
		expect(both.flatMap((r) => r.sent)).toHaveLength(1);
		expect(inFolder("Sent", draft.subject)).toHaveLength(1);
	});

	test("Raven was closed at the time: up to an hour late it still goes, and says how late", async () => {
		const draft = mail();
		await schedule(draft, at(HOUR));
		setSystemTime(new Date(start.getTime() + HOUR + 20 * MINUTE));
		expect((await run()).sent).toEqual([{ subject: draft.subject, to: "ada@example.com", lateMs: 20 * MINUTE }]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(1);
	});

	test("more than an hour late it is held and shown, and goes only when asked", async () => {
		const draft = mail();
		const view = await schedule(draft, at(HOUR));
		setSystemTime(new Date(start.getTime() + HOUR + LATE_SEND_MS + 1));
		const after = await run();
		expect(after.sent).toEqual([]);
		expect(after.items).toEqual([{ ...view, state: "late" }]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);

		const res = await readJson<Ok<{ kind: string }>>(await patch({ id: view.id, action: "send" }));
		expect(res.data.kind).toBe("sent");
		expect(inFolder("Sent", draft.subject)).toHaveLength(1);
		expect((await list()).items).toEqual([]);
	});

	test("the clock moved back: it waits for its time again", async () => {
		const draft = mail();
		await schedule(draft, at(HOUR));
		setSystemTime(new Date(start.getTime() - DAY));
		const after = await run();
		expect(after.sent).toEqual([]);
		expect(after.items[0]!.state).toBe("waiting");
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);
	});

	test("a reminder asked for in compose starts at the send, not at scheduling", async () => {
		const draft = mail({ remind: { days: 3 } });
		await schedule(draft, at(2 * DAY));
		setSystemTime(new Date(start.getTime() + 2 * DAY));
		const { sent } = await run();
		expect(sent[0]!.reminder).toEqual({ ok: true, dueAt: at(5 * DAY) });
		const reminders = await withDb((db) => db.select().from(followUps));
		expect(reminders.map((r) => r.dueAt.toISOString())).toEqual([at(5 * DAY)]);
	});

	test("one run sends at most five, the rest go on the next", async () => {
		for (let i = 0; i < 7; i++) await schedule(mail(), at(HOUR));
		setSystemTime(new Date(start.getTime() + HOUR));
		expect((await run()).sent).toHaveLength(5);
		expect((await run()).sent).toHaveLength(2);
	});
});

describe("each mailbox owns its scheduled mail", () => {
	test("another mailbox can't see, send, move, change or delete it", async () => {
		const draft = mail();
		const view = await schedule(draft, at(HOUR));
		const other = makeSession();
		expect((await list(other)).items).toEqual([]);
		setSystemTime(new Date(start.getTime() + HOUR));
		expect((await run(other)).sent).toEqual([]);
		for (const body of [
			{ id: view.id, action: "send" },
			{ id: view.id, action: "to-drafts" },
			{ id: view.id, action: "reschedule", sendAt: at(2 * HOUR) },
		]) {
			expect((await patch(body, other)).status).toBe(404);
		}
		expect((await remove(view.id, other)).status).toBe(404);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);
		expect((await list()).items).toHaveLength(1);
	});

	test("signed out at the time: it stays, and shows as late after the next sign-in", async () => {
		const draft = mail();
		await schedule(draft, at(HOUR));
		const other = makeSession();
		setSystemTime(new Date(start.getTime() + 3 * HOUR));
		await run(other);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);
		const again = makeSession({ email: me.email });
		expect((await run(again)).items.map((item) => item.state)).toEqual(["late"]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);
	});

	test("a row copied to another mailbox, or with its parts swapped, is unreadable and can't be sent", async () => {
		const first = await schedule(mail(), at(HOUR));
		const second = await schedule(mail(), at(HOUR));
		const rows = await rawRows();
		const a = rows.find((r) => r.id === first.id)!;
		const b = rows.find((r) => r.id === second.id)!;
		const { eq } = await import("drizzle-orm");
		await withDb((db) => db.update(scheduledSends).set({ sealed: b.sealed }).where(eq(scheduledSends.id, a.id)));
		await withDb((db) => db.update(scheduledSends).set({ body: a.sealed }).where(eq(scheduledSends.id, b.id)));

		const items = (await list()).items;
		expect(items.find((item) => item.id === first.id)).toMatchObject({ state: "unreadable", subject: "", to: "" });
		setSystemTime(new Date(start.getTime() + HOUR));
		const after = await run();
		expect(after.sent).toEqual([]);
		expect(after.items.find((item) => item.id === second.id)).toMatchObject({ state: "held", problem: "refused" });
		expect(devAllMessages().filter((m) => m.folder === "Sent" && m.date === at(HOUR))).toHaveLength(0);
		expect((await remove(first.id)).status).toBe(200);
	});

	test("the summary of a row does not open as its body", async () => {
		const view = await schedule(mail(), at(HOUR));
		const [row] = await rawRows();
		const { eq } = await import("drizzle-orm");
		await withDb((db) => db.update(scheduledSends).set({ body: row!.sealed }).where(eq(scheduledSends.id, view.id)));
		setSystemTime(new Date(start.getTime() + HOUR));
		const after = await run();
		expect(after.sent).toEqual([]);
		expect(after.items[0]).toMatchObject({ state: "held", problem: "refused" });
	});
});

describe("change your mind", () => {
	test("back to Drafts keeps everything, files included, and nothing is sent later", async () => {
		const draft = mail({ cc: "cc@example.com", bcc: "bcc@example.com", attachments: [{ filename: "notes.txt", contentType: "text/plain", contentBase64: btoa("the notes") }] });
		const view = await schedule(draft, at(HOUR), { mode: "forward" });
		const res = await readJson<Ok<{ draftUid: string }>>(await patch({ id: view.id, action: "to-drafts" }));
		const [copy] = inFolder("Drafts", draft.subject);
		expect(copy).toMatchObject({ uid: res.data.draftUid, text: draft.text });
		expect(res.data).toEqual({ draftUid: copy!.uid });
		expect(copy!.cc.map((c) => c.address)).toEqual(["cc@example.com"]);
		expect(copy!.bcc.map((b) => b.address)).toEqual(["bcc@example.com"]);
		expect(copy!.attachments.map((f) => f.filename)).toEqual(["notes.txt"]);
		const file = devGetAttachment("Drafts", copy!.uid, copy!.attachments[0]!.part!);
		expect(Buffer.from(file.bytes).toString()).toBe("the notes");

		setSystemTime(new Date(start.getTime() + HOUR));
		expect((await run()).sent).toEqual([]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);
		expect((await patch({ id: view.id, action: "to-drafts" })).status).toBe(404);
	});

	test("cancel racing the timer: it is sent or it is a draft, never both and never neither", async () => {
		for (let round = 0; round < 6; round++) {
			setSystemTime(start);
			const draft = mail();
			const view = await schedule(draft, at(HOUR));
			setSystemTime(new Date(start.getTime() + HOUR));
			const order = round % 2 ? [run(), patch({ id: view.id, action: "to-drafts" })] : [patch({ id: view.id, action: "to-drafts" }), run()];
			await Promise.all(order);
			const sent = inFolder("Sent", draft.subject).length;
			const drafts = inFolder("Drafts", draft.subject).length;
			expect([sent, drafts]).toBeOneOf([[1, 0], [0, 1]]);
			expect((await list()).items).toEqual([]);
		}
	});

	test("a new time moves it, and the old time no longer sends it", async () => {
		const draft = mail();
		const view = await schedule(draft, at(HOUR));
		const res = await readJson<Ok<ScheduledView>>(await patch({ id: view.id, action: "reschedule", sendAt: at(3 * HOUR) }));
		expect(res.data).toMatchObject({ id: view.id, dueAt: at(3 * HOUR), state: "waiting" });
		setSystemTime(new Date(start.getTime() + HOUR));
		expect((await run()).sent).toEqual([]);
		setSystemTime(new Date(start.getTime() + 3 * HOUR));
		expect((await run()).sent).toHaveLength(1);
		expect(inFolder("Sent", draft.subject)).toHaveLength(1);
	});

	test("a new time racing the timer never sends it before the new time", async () => {
		for (let round = 0; round < 6; round++) {
			setSystemTime(start);
			const draft = mail();
			const view = await schedule(draft, at(HOUR));
			setSystemTime(new Date(start.getTime() + HOUR));
			const move = () => patch({ id: view.id, action: "reschedule", sendAt: at(5 * HOUR) });
			await (round % 2 ? Promise.all([run(), move()]) : Promise.all([move(), run()]));
			const sent = inFolder("Sent", draft.subject).length;
			const left = (await list()).items.filter((item) => item.id === view.id);
			expect(sent + left.length).toBe(1);
			if (left.length) expect(left[0]).toMatchObject({ dueAt: at(5 * HOUR), state: "waiting" });
		}
	});

	test("a new time in the past is refused and changes nothing", async () => {
		const view = await schedule(mail(), at(HOUR));
		const res = await patch({ id: view.id, action: "reschedule", sendAt: at(-HOUR) });
		expect(res.status).toBe(400);
		expect((await readJson<Err>(res)).error).toBe("Pick a time in the future, within a year.");
		expect((await list()).items[0]!.dueAt).toBe(at(HOUR));
	});

	test("delete removes it for good", async () => {
		const draft = mail();
		const view = await schedule(draft, at(HOUR));
		expect((await remove(view.id)).status).toBe(200);
		expect((await remove(view.id)).status).toBe(404);
		setSystemTime(new Date(start.getTime() + HOUR));
		expect((await run()).sent).toEqual([]);
		expect(inFolder("Sent", draft.subject)).toHaveLength(0);
		expect(inFolder("Drafts", draft.subject)).toHaveLength(0);
	});
});

describe("guards", () => {
	test("401 without a session, 403 cross-origin, 400 on a bad body", async () => {
		expect((await call(GET, req("/api/scheduled", { session: null }))).status).toBe(401);
		expect((await call(POST, req("/api/scheduled", { method: "POST", session: me, origin: "https://evil.example" }))).status).toBe(403);
		expect((await patch({ id: "nope", action: "send" })).status).toBe(400);
		expect((await patch({ id: crypto.randomUUID(), action: "explode" })).status).toBe(400);
		expect((await remove("nope")).status).toBe(400);
	});
});
