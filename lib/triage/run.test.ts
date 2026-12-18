import { describe, expect, test } from "bun:test";
import type { ThreadRow } from "@/lib/mail/thread";
import type { MailSummary, TriageCategory } from "@/lib/mail/types";
import { chunk, formatRunTime, planRun, proposeMove, runQueue, summarize, type Decision } from "@/lib/triage/run";

function mail(uid: number, over: Partial<MailSummary> & { seen?: boolean; flagged?: boolean } = {}): MailSummary {
	const { seen = false, flagged = false, ...rest } = over;
	return {
		uid: String(uid),
		folder: "INBOX",
		subject: `Subject ${uid}`,
		from: { name: `Sender ${uid}`, address: `s${uid}@x.example` },
		to: [],
		preview: "",
		date: new Date(Date.UTC(2026, 11, 18, 10, 0, 0) - uid * 60_000).toISOString(),
		flags: { seen, flagged, answered: false, draft: false },
		hasAttachments: false,
		...rest,
	};
}

function row(members: MailSummary[], threadIds: string[] = []): ThreadRow {
	return {
		key: members[0]!.uid,
		latest: members[0]!,
		members,
		unread: members.some((m) => !m.flags.seen),
		flagged: members.some((m) => m.flags.flagged),
		hasAttachments: false,
		people: [],
		threadIds,
	};
}

const CATEGORIES: TriageCategory[] = ["primary", "updates", "receipts", "promotions", "newsletters", "social", "other"];

describe("proposeMove", () => {
	test("never picks trash or unsubscribe, whatever the mail looks like", () => {
		for (const category of CATEGORIES) {
			for (const urgency of [0, 0.34, 0.67, 1]) {
				for (const needsReply of [true, false]) {
					for (const flagged of [true, false]) {
						for (const canArchive of [true, false]) {
							const { move } = proposeMove({ category, urgency, needsReply }, { flagged, canArchive });
							expect(["archive", "keep", "later"]).toContain(move);
							if (!canArchive) expect(move).not.toBe("archive");
						}
					}
				}
			}
		}
	});

	test("mail from a person is kept, never archived", () => {
		expect(proposeMove({ category: "primary", urgency: 0, needsReply: false }, { flagged: false, canArchive: true })).toEqual({
			move: "keep",
			why: "Looks like it is from a person",
		});
		expect(proposeMove({ category: "other", urgency: 0, needsReply: false }, { flagged: false, canArchive: true }).move).toBe("keep");
	});

	test("mail that needs a reply is kept for later", () => {
		expect(proposeMove({ category: "primary", urgency: 0, needsReply: true }, { flagged: false, canArchive: true }).move).toBe("later");
	});

	test("urgent or starred mail stays, even a newsletter", () => {
		expect(proposeMove({ category: "newsletters", urgency: 1, needsReply: false }, { flagged: false, canArchive: true }).move).toBe("keep");
		expect(proposeMove({ category: "promotions", urgency: 0, needsReply: false }, { flagged: true, canArchive: true })).toEqual({
			move: "keep",
			why: "You starred this",
		});
	});

	test.each(["promotions", "newsletters", "social", "receipts", "updates"] as const)("quiet %s mail is archived", (category) => {
		expect(proposeMove({ category, urgency: 0, needsReply: false }, { flagged: false, canArchive: true }).move).toBe("archive");
	});
});

describe("runQueue", () => {
	test("unread first, newest first in each part, capped", () => {
		const rows = [row([mail(1, { seen: true })]), row([mail(4)]), row([mail(2)]), row([mail(3, { seen: true })])];
		expect(runQueue(rows).map((r) => r.key)).toEqual(["2", "4", "1", "3"]);
		expect(runQueue(rows, 3).map((r) => r.key)).toEqual(["2", "4", "1"]);
	});
});

describe("planRun", () => {
	const queue = [
		row([mail(1), mail(11, { seen: true })], ["t1"]),
		row([mail(2)]),
		row([mail(3), mail(13)]),
		row([mail(4, { flagged: true, seen: true })]),
		row([mail(5)], ["t5"]),
		row([mail(6)]),
	];
	const picks: Decision[] = [
		{ move: "archive", proposed: "archive" },
		{ move: "keep", proposed: "keep" },
		{ move: "later", proposed: "keep" },
		{ move: "later", proposed: "keep" },
		{ move: "trash", proposed: "archive" },
		{ move: "unsubscribe", proposed: "archive" },
	];

	test("each move reaches every message of its conversation, and nothing else", () => {
		expect(planRun(queue, picks)).toEqual({
			archive: { uids: ["1", "11"], threadIds: ["t1"] },
			trash: { uids: ["5"], threadIds: ["t5"] },
			read: ["2", "3", "13"],
			star: ["3"],
			unsubscribe: [{ key: "6", uid: "6", sender: "Sender 6", uids: ["6"], threadIds: [] }],
		});
	});

	test("an email with no decision is left alone", () => {
		expect(planRun(queue, picks.slice(0, 1))).toEqual({
			archive: { uids: ["1", "11"], threadIds: ["t1"] },
			trash: { uids: [], threadIds: [] },
			read: [],
			star: [],
			unsubscribe: [],
		});
		expect(planRun(queue, [])).toEqual({ archive: { uids: [], threadIds: [] }, trash: { uids: [], threadIds: [] }, read: [], star: [], unsubscribe: [] });
	});

	test("summarize counts moves and how often the pick was taken", () => {
		expect(summarize(picks)).toEqual({ total: 6, byMove: { archive: 1, keep: 1, later: 2, trash: 1, unsubscribe: 1 }, agreed: 2 });
	});
});

describe("helpers", () => {
	test("chunk splits long uid lists", () => {
		expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
		expect(chunk([], 2)).toEqual([]);
	});

	test("formatRunTime", () => {
		expect(formatRunTime(0)).toBe("0 s");
		expect(formatRunTime(24_400)).toBe("24 s");
		expect(formatRunTime(60_000)).toBe("1 min");
		expect(formatRunTime(100_000)).toBe("1 min 40 s");
	});
});
