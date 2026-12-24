import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { RuleEventRow } from "@/lib/db/schema";
import { startImapServer } from "@/test/helpers/imap-server";
import { answers, fakeJev } from "@/test/helpers/jev";

const rows = new Map<string, RuleEventRow>();
let notesFail = false;

const realRepo = await import("@/lib/rules/events-repo");
mock.module("@/lib/rules/events-repo", () => ({
	...realRepo,
	judgedFingerprints: async () => new Set([...rows.values()].map((row) => row.fingerprint)),
	claimEvent: async (values: RuleEventRow) => {
		rows.set(values.id, { ...values, applied: false, undone: false, createdAt: new Date() });
		return values.id;
	},
	settleEvent: async (_key: string, id: string, patch: Partial<RuleEventRow>) => {
		if (notesFail) throw new Error("database is away");
		rows.set(id, { ...rows.get(id)!, ...patch });
	},
	listEvents: async () => [...rows.values()],
	getEvent: async (_key: string, id: string) => rows.get(id)!,
	claimUndo: async (_key: string, id: string) => {
		rows.set(id, { ...rows.get(id)!, undone: true });
		return true;
	},
	releaseUndo: async (_key: string, id: string) => void rows.set(id, { ...rows.get(id)!, undone: false }),
	pruneEvents: async () => {},
}));

const realService = await import("@/lib/rules/service");
mock.module("@/lib/rules/service", () => ({
	...realService,
	getRules: async () => [{ id: "r", criteria: "receipts", action: "trash", enabled: true }],
}));

const realImap = await import("@/lib/mail/imap");
mock.module("@/lib/mail/imap", () => ({
	...realImap,
	rulesBatch: async () => ({
		folder: "INBOX",
		uidValidity: "1",
		messages: [{ uid: "7", messageId: "<7@x>", folder: "INBOX", subject: "Receipt", preview: "", from: { address: "shop@x.example" } }],
	}),
}));

const { runRules } = await import("@/lib/rules/run");
const { getActivity, undoActivity } = await import("@/lib/rules/activity");
const { getSnapshot } = await import("@/lib/mail/snapshot");

const server = await startImapServer({ capabilities: "IMAP4rev1 UIDPLUS SPECIAL-USE" });
const session = server.session();

afterAll(() => server.close());

beforeEach(() => {
	rows.clear();
	notesFail = false;
	server.reset();
	fakeJev.enabled = true;
	fakeJev.systemOne.mockResolvedValue(answers({ rules: { choice: "r0", confidence: 0.99, probabilities: { r0: 0.99, none: 0.01 } } }));
});

describe("a rule whose move the mail server refuses", () => {
	test("is not written down as done, says why, erases nothing and is not tried again", async () => {
		server.refuse.add("UID COPY");
		expect(await runRules(session)).toMatchObject({ judged: 1, applied: 0 });
		const [event] = await getActivity(session);
		expect(event).toMatchObject({ applied: false, undoable: false });
		expect(event!.why).toContain("Your mail server refused to move that");
		expect(server.changes()).toEqual(["UID COPY 7 Trash"]);

		expect(await runRules(session)).toMatchObject({ judged: 0, applied: 0 });
		expect(fakeJev.systemOne).toHaveBeenCalledTimes(1);
		expect(server.changes()).toHaveLength(1);
	});

	test("an undo that is refused says so and can be tried again", async () => {
		await runRules(session);
		const [event] = await getActivity(session);
		expect(event).toMatchObject({ applied: true, undoable: true, dest: "Trash", newUid: "42" });

		server.refuse.add("UID COPY");
		await expect(undoActivity(session, event!.id)).rejects.toMatchObject({
			code: "mailbox_unavailable",
			message: "Your mail server refused to move that. It is still in its old folder.",
		});
		expect((await getActivity(session))[0]).toMatchObject({ undone: false, undoable: true });

		server.refuse.clear();
		expect(await undoActivity(session, event!.id)).toMatchObject({ undone: true });
	});
});

describe("a rule whose connection drops during the move", () => {
	test("says that it may not have been done, never that it was refused", async () => {
		server.hangUp.add("UID COPY");
		expect(await runRules(session)).toMatchObject({ judged: 1, applied: 0 });
		const [event] = await getActivity(session);
		expect(event).toMatchObject({ applied: false, undoable: false });
		expect(event!.why).toContain("it may not have been done: The connection to your mail server dropped");
		expect(event!.why).not.toContain("refused");
	});

	const asked = async () => {
		server.lines.length = 0;
		await getSnapshot(session, { days: 7 });
		return server.lines.length;
	};

	test("the numbers on the Overview are counted again, since the mail may have moved", async () => {
		await asked();
		expect(await asked()).toBe(0);
		server.hangUp.add("UID COPY");
		expect(await runRules(session)).toMatchObject({ applied: 0 });
		server.hangUp.clear();
		expect(await asked()).toBeGreaterThan(0);
	});

	test("they are counted again too when the mail moved but its note could not be saved", async () => {
		await asked();
		expect(await asked()).toBe(0);
		notesFail = true;
		await expect(runRules(session)).rejects.toThrow("database is away");
		expect(server.changes()).toContain("UID COPY 7 Trash");
		expect(await asked()).toBeGreaterThan(0);
	});

	test("an undo that is cut off doesn't blame a full mailbox and can be tried again", async () => {
		await runRules(session);
		const [event] = await getActivity(session);

		server.hangUp.add("UID COPY");
		const failure = await undoActivity(session, event!.id).catch((err) => err);
		expect(failure).toMatchObject({ code: "mailbox_unavailable", hint: "You can try Undo again." });
		expect(failure.message).toStartWith("The connection to your mail server dropped");
		expect((await getActivity(session))[0]).toMatchObject({ undone: false, undoable: true });

		server.hangUp.clear();
		expect(await undoActivity(session, event!.id)).toMatchObject({ undone: true });
	});
});
