import { beforeEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";
import { sessionKey } from "@/lib/server/session-key";
import type { ComposeDraft } from "@/lib/mail/types";
import type { MailSession } from "@/lib/session";
import { postMail, sendMail } from "@/test/helpers/send";
import { makeSession, signIn } from "@/test/helpers/session";
import { afterQueue } from "@/test/state";

// The real-server path of saving and sending, with the IMAP layer recorded.

const calls: string[] = [];
let appendUid: string | undefined;
let searchUid: string | null;
let appendFails = false;
let rawSaved = "";
let rawSent = "";
let sendFails: Error | null = null;
let sendHolds: Promise<void> | null = null;

const imap = path.resolve(import.meta.dir, "../mail/imap.ts");
const realImap = await import(imap);
mock.module(imap, () => ({
	...realImap,
	resolveSpecial: async (_s: unknown, role: string) =>
		({ "\\Drafts": "Drafts", "\\Junk": "Junk", "\\Inbox": "INBOX" })[role] ?? "Sent",
	moveMessages: async (_s: unknown, folder: string, uids: string[], to: string, opts?: { notJunk?: boolean }) => {
		calls.push(`move ${folder} ${uids.join(",")} -> ${to}${opts?.notJunk ? " notJunk" : ""}`);
	},
	appendRaw: async (_s: unknown, mailbox: string, raw: Buffer) => {
		calls.push(`append ${mailbox}`);
		if (appendFails) throw new Error("NO [OVERQUOTA]");
		rawSaved = raw.toString();
		return appendUid ? { uid: appendUid } : {};
	},
	findUidByMessageId: async (_s: unknown, folder: string, mid: string) => {
		calls.push(`search ${folder} ${mid.startsWith("<") ? "<mid>" : mid}`);
		return searchUid;
	},
	deleteMessages: async (_s: unknown, folder: string, uids: string[], trash: string | null) => {
		calls.push(`delete ${folder} ${uids.join(",")} trash=${trash}`);
	},
	setFlags: async (_s: unknown, folder: string, uids: string[], changes: { add?: string[] }) => {
		calls.push(`flag ${folder} ${uids.join(",")} ${changes.add?.join(",")}`);
	},
}));

const smtp = path.resolve(import.meta.dir, "../mail/smtp.ts");
const realSmtp = await import(smtp);
mock.module(smtp, () => ({
	...realSmtp,
	sendRaw: async (_s: unknown, raw: Buffer) => {
		await sendHolds;
		if (sendFails) throw sendFails;
		calls.push("smtp send");
		rawSent = raw.toString();
	},
	serverSavesSentCopy: () => true,
}));

const snapshot = path.resolve(import.meta.dir, "../mail/snapshot.ts");
const realSnapshot = { ...(await import(snapshot)) };
let snapshotFails = false;
mock.module(snapshot, () => ({
	...realSnapshot,
	invalidateSnapshot: () => {
		if (snapshotFails) throw new Error("cache trouble");
	},
}));

const { moveMessagesAction, saveDraftAction } = await import("@/lib/actions/mail");

const draft: ComposeDraft = { to: "a@x.com", bcc: "secret@x.com", subject: "Plan", text: "hello" };
let account = "";
let me: MailSession;

beforeEach(() => {
	calls.length = 0;
	appendUid = undefined;
	searchUid = null;
	appendFails = false;
	rawSaved = "";
	rawSent = "";
	sendFails = null;
	sendHolds = null;
	snapshotFails = false;
	me = signIn(makeSession({ dev: false }));
	account = sessionKey(me);
});

describe("saveDraftAction over IMAP", () => {
	test("appends first, then deletes the copy it replaces, in Drafts, for good", async () => {
		appendUid = "42";
		const res = await saveDraftAction(account, { draft, draftUid: "41" });
		expect(res).toEqual({ ok: true, data: { uid: "42" } });
		expect(calls).toEqual(["append Drafts", "delete Drafts 41 trash=null"]);
	});

	test("keeps Bcc in the saved copy, so a reopened draft still has it", async () => {
		appendUid = "42";
		await saveDraftAction(account, { draft });
		expect(rawSaved).toMatch(/^Bcc: secret@x\.com/m);
	});

	test("without UIDPLUS, finds the new copy by its Message-ID", async () => {
		searchUid = "77";
		const res = await saveDraftAction(account, { draft, draftUid: "41" });
		expect(res).toEqual({ ok: true, data: { uid: "77" } });
		expect(calls).toEqual(["append Drafts", "search Drafts <mid>", "delete Drafts 41 trash=null"]);
	});

	test("if the new copy can't be found, the old one still goes and no uid comes back", async () => {
		const res = await saveDraftAction(account, { draft, draftUid: "41" });
		expect(res).toEqual({ ok: true, data: { uid: undefined } });
		expect(calls.at(-1)).toBe("delete Drafts 41 trash=null");
	});

	test("a failed append never deletes the old copy", async () => {
		appendFails = true;
		const res = await saveDraftAction(account, { draft, draftUid: "41" });
		expect(res.ok).toBe(false);
		expect(calls).toEqual(["append Drafts"]);
	});
});

describe("sending over IMAP", () => {
	test("sent mail never carries the Bcc header", async () => {
		const realBuild = realSmtp.buildRawMessage as typeof import("@/lib/mail/smtp").buildRawMessage;
		const { raw } = await realBuild(makeSession({ dev: false }), draft);
		expect(raw.toString()).not.toMatch(/^Bcc:/im);
	});

	test("answers with the Message-ID that is in the mail, so a reminder can find its replies", async () => {
		const res = await sendMail(me, { draft });
		if (!res.ok) throw new Error(res.error);
		expect(/^Message-ID: (.*)$/im.exec(rawSent)?.[1]?.trim()).toBe(res.data.messageId);
	});

	test("the mail server says no: not sent, in its own words", async () => {
		sendFails = new Error("550 No such user");
		expect(await sendMail(me, { draft, draftUid: "41" })).toEqual({ ok: false, error: "550 No such user", code: "not_sent" });
		expect(calls).toEqual([]);
	});

	test("trouble after the mail server took it is not a failed send", async () => {
		snapshotFails = true;
		const res = await sendMail(me, { draft });
		if (!res.ok) throw new Error(res.error);
		expect(/^Message-ID: (.*)$/im.exec(rawSent)?.[1]?.trim()).toBe(res.data.messageId);
	});

	test("the mail server never answers: unsure, and the draft copy stays", async () => {
		sendFails = new realSmtp.SendUnsureError(new Error("closed"));
		expect(await sendMail(me, { draft, draftUid: "41" })).toMatchObject({ ok: false, code: "unsure" });
		expect(calls).toEqual([]);
	});

	test("the first byte goes out before the mail does, and the server finishes without the page", async () => {
		const gate = Promise.withResolvers<void>();
		sendHolds = gate.promise;
		afterQueue.length = 0;
		const res = await postMail(me, { draft });
		const reader = res.body!.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toBe(" ");
		expect(res.headers.get("cache-control")).toBe("private, no-store, no-transform");
		expect(calls).toEqual([]);
		await reader.cancel();
		expect(afterQueue).toHaveLength(1);
		const finished = afterQueue[0]!() as Promise<unknown>;
		gate.resolve();
		expect(await finished).toMatchObject({ ok: true });
		expect(calls).toEqual(["smtp send"]);
	});

	test("removes the draft copy only after the message is sent", async () => {
		const res = await sendMail(me, { draft, draftUid: "41" });
		expect(res.ok).toBe(true);
		expect(calls).toEqual(["smtp send", "delete Drafts 41 trash=null"]);
	});
});

describe("sending over IMAP: \\Answered", () => {
	test("with a source, flags it directly", async () => {
		await sendMail(me, { draft: { ...draft, source: { folder: "Work", uid: "9" } } });
		expect(calls).toContain("flag Work 9 \\Answered");
	});

	test("without one, finds the original in INBOX by In-Reply-To", async () => {
		searchUid = "55";
		await sendMail(me, { draft: { ...draft, inReplyTo: "<orig@x>" } });
		expect(calls).toEqual(["smtp send", "search INBOX <mid>", "flag INBOX 55 \\Answered"]);
	});

	test("nothing found, nothing flagged", async () => {
		await sendMail(me, { draft: { ...draft, inReplyTo: "<orig@x>" } });
		expect(calls.some((c) => c.startsWith("flag"))).toBe(false);
	});
});

describe("moveMessagesAction over IMAP: not spam", () => {
	test("Junk to Inbox tells the server it isn't spam", async () => {
		await moveMessagesAction(account, { folder: "Junk", uids: ["3"], destination: "INBOX" });
		expect(calls).toEqual(["move Junk 3 -> INBOX notJunk"]);
	});

	test("other moves out of Junk, and into the Inbox from elsewhere, stay plain", async () => {
		await moveMessagesAction(account, { folder: "Junk", uids: ["3"], destination: "Archive" });
		await moveMessagesAction(account, { folder: "Trash", uids: ["4"], destination: "INBOX" });
		expect(calls).toEqual(["move Junk 3 -> Archive", "move Trash 4 -> INBOX"]);
	});
});
