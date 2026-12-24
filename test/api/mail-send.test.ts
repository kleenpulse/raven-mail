import { beforeEach, describe, expect, test } from "bun:test";
import { devAllMessages } from "@/lib/mail/dev-store";
import { SEND_LIMITS } from "@/lib/mail/send-limits";
import type { MailSession } from "@/lib/session";
import { ACCOUNT_HEADER } from "@/lib/account-request";
import { sessionKey } from "@/lib/server/session-key";
import { call, ORIGIN, readJson, req } from "../helpers/request";
import { postMail, sendMail } from "../helpers/send";
import { makeSession, sessionCookie } from "../helpers/session";

type Err = { ok: false; error: string; code: string };

let me: MailSession;
let n = 0;
const mail = (over: object = {}) => ({ to: "ada@example.com", subject: `Send ${++n} ${crypto.randomUUID()}`, text: "Hello.", ...over });
const sent = (subject: string) => devAllMessages().filter((m) => m.folder === "Sent" && m.subject === subject);

beforeEach(() => {
	me = makeSession();
});

describe("POST /api/mail/send: one send id, one mail", () => {
	test("the same request twice at once, and once more later: one mail, one answer", async () => {
		const draft = mail();
		const sendId = crypto.randomUUID();
		const [first, second] = await Promise.all([sendMail(me, { draft, sendId }), sendMail(me, { draft, sendId })]);
		const third = await sendMail(me, { draft, sendId });
		expect(sent(draft.subject)).toHaveLength(1);
		expect(first).toEqual({ ok: true, data: { messageId: `<${sendId}@dev.local>` } });
		expect([second, third]).toEqual([first, first]);
	});

	test("a second press on Send is a new id, so it is a second mail", async () => {
		const draft = mail();
		await sendMail(me, { draft });
		await sendMail(me, { draft });
		expect(new Set(sent(draft.subject).map((m) => m.messageId)).size).toBe(2);
	});

	test("another mailbox may use the same id for its own mail", async () => {
		const sendId = crypto.randomUUID();
		const mine = mail();
		const theirs = mail();
		await sendMail(me, { draft: mine, sendId });
		await sendMail(makeSession(), { draft: theirs, sendId });
		expect([sent(mine.subject).length, sent(theirs.subject).length]).toEqual([1, 1]);
	});

	test("a mail sent again after a lost answer keeps the first Message-ID", async () => {
		const draft = mail();
		const first = crypto.randomUUID();
		await sendMail(me, { draft, sendId: first });
		const again = await sendMail(me, { draft, resendOf: first });
		expect(again).toMatchObject({ ok: true, data: { messageId: `<${first}@dev.local>` } });
		expect(sent(draft.subject).map((m) => m.messageId)).toEqual([`<${first}@dev.local>`, `<${first}@dev.local>`]);
	});
});

describe("POST /api/mail/send: what it refuses", () => {
	test("another site, and nobody signed in", async () => {
		const draft = mail();
		expect((await postMail(me, { draft }, { origin: "https://evil.example" })).status).toBe(403);
		const res = await postMail(null, { draft });
		expect(res.status).toBe(401);
		expect(await readJson<Err>(res)).toEqual({ ok: false, error: "Not signed in.", code: "unauthorized" });
		expect(sent(draft.subject)).toHaveLength(0);
	});

	test("a mailbox that isn't signed in here", async () => {
		const draft = mail();
		expect((await postMail(me, { draft }, { account: sessionKey(makeSession()) })).status).toBe(401);
		expect(sent(draft.subject)).toHaveLength(0);
	});

	test("a form post, which another site could make without asking first", async () => {
		const draft = mail();
		const { POST } = await import("@/app/api/mail/send/route");
		const body = JSON.stringify({ draft, sendId: crypto.randomUUID() });
		const res = await call(POST, req("/api/mail/send", { body, session: me, origin: null, headers: { "content-type": "text/plain" } }));
		expect(res.status).toBe(415);
		expect(sent(draft.subject)).toHaveLength(0);
	});

	test.each([
		["no recipient", { draft: { to: " ", subject: "x", text: "x" } }, "Add at least one recipient."],
		["a bad draft uid", { draft: { to: "a@x.com", subject: "x", text: "x" }, draftUid: "1:*" }, "Invalid message id."],
		["a send id that isn't one", { draft: { to: "a@x.com", subject: "x", text: "x" }, sendId: "1; drop" }, "Invalid send id."],
		["a Message-ID smuggled in", { draft: { to: "a@x.com", subject: "x", text: "x" }, resendOf: "x>\r\nBcc: b@x.com" }, "Invalid send id."],
	])("%s", async (_label, input, error) => {
		const before = devAllMessages().length;
		const res = await postMail(me, input);
		expect(res.status).toBe(400);
		expect(await readJson<Err>(res)).toEqual({ ok: false, error, code: "bad_request" });
		expect(devAllMessages()).toHaveLength(before);
	});

	test("a body over the limit, before it is read, and before the end when the size wasn't told", async () => {
		const { POST } = await import("@/app/api/mail/send/route");
		const headers = { "content-type": "application/json", "content-length": String(SEND_LIMITS.selfHosted.body + 1) };
		const told = await call(POST, req("/api/mail/send", { body: "{}", session: me, headers }));
		expect(told.status).toBe(413);

		let pulled = 0;
		const endless = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled += 1;
				controller.enqueue(new Uint8Array(1024 * 1024).fill(32));
			},
		});
		const request = new Request(`${ORIGIN}/api/mail/send`, {
			method: "POST",
			headers: { "content-type": "application/json", host: "localhost:3000", origin: ORIGIN, cookie: sessionCookie(me), [ACCOUNT_HEADER]: sessionKey(me) },
			body: endless,
		});
		expect((await call(POST, request)).status).toBe(413);
		expect(pulled).toBeLessThan(32);
	});

	test("without a login the body is never read", async () => {
		const { POST } = await import("@/app/api/mail/send/route");
		let pulled = 0;
		const body = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					pulled += 1;
					controller.enqueue(new Uint8Array(1024));
				},
			},
			{ highWaterMark: 0 },
		);
		const request = new Request(`${ORIGIN}/api/mail/send`, { method: "POST", headers: { "content-type": "application/json" }, body });
		expect((await call(POST, request)).status).toBe(401);
		expect(pulled).toBe(0);
	});
});
