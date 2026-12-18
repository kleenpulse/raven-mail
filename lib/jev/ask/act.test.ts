import { describe, expect, test } from "bun:test";
import { enrichSnapshot, type EnrichedRow } from "@/lib/insights/metrics";
import type { EnvelopeRow, Snapshot } from "@/lib/insights/types";
import { ACT_LIMIT, proposeAction, ruleWording } from "@/lib/jev/ask/act";
import { heuristicPlan } from "@/lib/jev/ask/heuristic-plan";
import { needsFlag } from "@/lib/jev/ask/needs-flag";
import type { AskPlan } from "@/lib/jev/ask/types";
import type { MessagesCache } from "@/lib/mail/cache-pages";
import type { MailSummary } from "@/lib/mail/types";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 8, 24, 15, 0);
const ME = { address: "me@raven.dev", name: "Me" };
const maya = { name: "Maya Chen", address: "maya@northwind.example" };

function rows(parts: (Partial<EnvelopeRow> & { folder: "inbox" | "sent" })[]): EnrichedRow[] {
	const snapshot: Snapshot = {
		v: 1,
		account: ME.address,
		fetchedAt: NOW,
		days: 30,
		inbox: { path: "INBOX", unseen: 0, total: parts.length },
		sent: { path: "Sent" },
		truncated: false,
		rows: parts.map((p, i) => ({
			id: `${p.folder}:${i + 1}`,
			path: p.folder === "inbox" ? "INBOX" : "Sent",
			uid: i + 1,
			date: NOW - (i + 1) * HOUR,
			from: p.folder === "inbox" ? maya : ME,
			to: p.folder === "inbox" ? [ME] : [maya],
			cc: [],
			subject: `Message ${i + 1}`,
			references: [],
			seen: true,
			flagged: false,
			answered: false,
			size: 1000,
			hasAttachments: false,
			attachmentBytes: 0,
			hasCalendar: false,
			autoSubmitted: false,
			bulk: false,
			...p,
		})),
	};
	return enrichSnapshot(snapshot, { now: NOW, tz: "UTC" }).rows.sort((a, b) => b.date - a.date);
}

const plan = (question: string): AskPlan => heuristicPlan(question, [maya], "any");
const uids = (proposal: ReturnType<typeof proposeAction>) => proposal.action?.targets.map((t) => `${t.folder}:${t.uid}`);

describe("proposeAction", () => {
	test("asks first and lists every matched Inbox row", () => {
		const proposal = proposeAction("archive", rows([{ folder: "inbox" }, { folder: "inbox" }]), plan("from Maya"), NOW);
		expect(proposal.headline).toBe("Archive 2 emails?");
		expect(proposal.sentence).toBe("Read as: From someone. Nothing changes until you confirm.");
		expect(uids(proposal)).toEqual(["INBOX:1", "INBOX:2"]);
		expect(proposal.action).toMatchObject({ kind: "archive", total: 2 });
	});

	test("a Sent row in the match set is never a target", () => {
		const proposal = proposeAction("trash", rows([{ folder: "inbox" }, { folder: "sent" }, { folder: "inbox" }]), plan("from Maya"), NOW);
		expect(proposal.headline).toBe("Move 2 emails to Trash?");
		expect(uids(proposal)).toEqual(["INBOX:1", "INBOX:3"]);
	});

	test("only Sent rows: nothing to do, and no action", () => {
		const proposal = proposeAction("archive", rows([{ folder: "sent" }]), plan("from Maya"), NOW);
		expect(proposal).toEqual({ headline: "Nothing to archive", sentence: "Read as: From someone. No Inbox mail matched." });
	});

	test("mark as read only takes unread rows", () => {
		const proposal = proposeAction("read", rows([{ folder: "inbox", seen: false }, { folder: "inbox" }]), plan("from Maya"), NOW);
		expect(proposal.headline).toBe("Mark 1 email as read?");
		expect(uids(proposal)).toEqual(["INBOX:1"]);
		expect(proposeAction("read", rows([{ folder: "inbox" }]), plan("from Maya"), NOW)).toEqual({
			headline: "Nothing to mark as read",
			sentence: "Read as: From someone. All of it is already read.",
		});
	});

	test("star never takes a row that is already starred", () => {
		const proposal = proposeAction("star", rows([{ folder: "inbox", flagged: true }, { folder: "inbox" }]), plan("from Maya"), NOW);
		expect(uids(proposal)).toEqual(["INBOX:2"]);
		expect(proposeAction("star", rows([{ folder: "inbox", flagged: true }]), plan("from Maya"), NOW).sentence).toBe(
			"Read as: From someone. All of it is already starred.",
		);
	});

	test("over the cap: the first 200, and the words say so", () => {
		const many = rows(Array.from({ length: ACT_LIMIT + 31 }, () => ({ folder: "inbox" as const })));
		const proposal = proposeAction("archive", many, plan("from Maya"), NOW);
		expect(proposal.headline).toBe("Archive 200 emails?");
		expect(proposal.sentence).toBe("Read as: From someone. This is the first 200 of 231. Nothing changes until you confirm.");
		expect(proposal.action?.targets).toHaveLength(ACT_LIMIT);
		expect(proposal.action?.total).toBe(231);
		expect(uids(proposal)?.[0]).toBe("INBOX:1");
	});

	test("no list to act on: asks which mail", () => {
		expect(proposeAction("read", null, plan("how fast do I reply"), NOW)).toEqual({
			headline: "Which mail should I mark as read?",
			sentence: "Name a sender, a topic or a kind of mail, like receipts, newsletters or unread mail.",
		});
	});

	test("an age says how far back Raven read", () => {
		const aged = { ...plan(""), olderThanDays: 14 };
		expect(proposeAction("archive", rows([{ folder: "inbox" }]), aged, NOW).sentence).toBe(
			"Read as: All Inbox mail. I mostly read the last 30 days of mail, so older mail may be missing. Nothing changes until you confirm.",
		);
	});

	test("the rule wording rides along only when given", () => {
		expect(proposeAction("archive", rows([{ folder: "inbox" }]), plan("from Maya"), NOW, "Emails from maya@northwind.example").action?.ruleWording).toBe(
			"Emails from maya@northwind.example",
		);
		expect(proposeAction("archive", rows([{ folder: "inbox" }]), plan("from Maya"), NOW).action).not.toHaveProperty("ruleWording");
	});
});

describe("ruleWording", () => {
	test("a sender becomes the wording the reader menu uses", () => {
		expect(ruleWording(plan("from Maya"), "from Maya")).toBe("Emails from maya@northwind.example");
	});

	test("a kind of mail keeps the user's words", () => {
		expect(ruleWording(plan("receipts from Stripe"), "receipts from Stripe")).toBe("Receipts from Stripe");
		expect(ruleWording(plan("promotion"), "promotion")).toBe("Promotion");
	});

	test.each([
		["an age", { ...plan("promotion"), olderThanDays: 14 }, "promotion"],
		["a time range", { ...plan("promotion"), timeframe: "this_week" as const }, "promotion"],
		["unread only", { ...plan("unread newsletters") }, "unread newsletters"],
		["unread mail", plan("unread"), "unread"],
		["files", plan("attachments"), "attachments"],
		["no words", plan(""), ""],
		["a sender plus a topic", plan("roadmap from Maya"), "roadmap from Maya"],
		["mail you sent", { ...plan("promotion"), scope: "sent" as const }, "promotion"],
	])("no rule for %s", (_name, p, text) => {
		expect(ruleWording(p, text)).toBeUndefined();
	});
});

describe("needsFlag", () => {
	const message = (uid: string, flags: Partial<MailSummary["flags"]>): MailSummary => ({
		uid,
		folder: "INBOX",
		subject: uid,
		from: { address: "ada@x.example" },
		to: [],
		preview: "",
		date: "2026-12-01T10:00:00.000Z",
		flags: { seen: false, flagged: false, answered: false, draft: false, ...flags },
		hasAttachments: false,
	});
	const cache = (messages: MailSummary[]): MessagesCache => ({ pages: [{ messages, count: messages.length }], pageParams: [null] });

	test("drops rows a cached list already shows with the flag", () => {
		const lists = [cache([message("1", { flagged: true }), message("2", {})]), undefined, cache([message("3", { seen: true })])];
		expect(needsFlag(lists, ["1", "2", "3", "4"], "flagged")).toEqual(["2", "3", "4"]);
		expect(needsFlag(lists, ["1", "2", "3", "4"], "seen")).toEqual(["1", "2", "4"]);
	});

	test("with nothing cached, every row still needs it", () => {
		expect(needsFlag([], ["1", "2"], "seen")).toEqual(["1", "2"]);
	});
});
