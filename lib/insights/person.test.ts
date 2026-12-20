import { describe, expect, test } from "bun:test";
import { computeOverview } from "@/lib/insights/metrics";
import { computePerson, MIN_REPLY_SAMPLES, PERSON_CONVERSATIONS, PERSON_FILES } from "@/lib/insights/person";
import type { EnvelopeRow, Snapshot } from "@/lib/insights/types";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 8, 24, 15, 0);
const ME = { address: "me@raven.dev", name: "Me" };
const maya = { name: "Maya Chen", address: "maya@northwind.example" };
const priya = { name: "Priya Raman", address: "priya@fieldwork.example" };
const billing = { name: "Billing", address: "billing@fastmail.example" };
const OPTIONS = { now: NOW, tz: "UTC", self: [ME.address] };

let uid = 1;
function row(partial: Partial<EnvelopeRow> & Pick<EnvelopeRow, "folder" | "from" | "date">): EnvelopeRow {
	const n = uid++;
	return {
		id: `${partial.folder}:${n}`,
		path: partial.folder === "inbox" ? "INBOX" : "Sent",
		uid: n,
		to: [ME],
		cc: [],
		subject: "Hello",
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
		...partial,
	};
}

function snapshot(rows: EnvelopeRow[], over: Partial<Snapshot> = {}): Snapshot {
	return {
		v: 1,
		account: ME.address,
		fetchedAt: NOW,
		days: 30,
		inbox: { path: "INBOX", unseen: 0, total: rows.length },
		sent: { path: "Sent" },
		rows,
		truncated: false,
		...over,
	};
}

function asked(n: number, hoursAgo: number, replyAfterHours: number | null, over: Partial<EnvelopeRow> = {}): EnvelopeRow[] {
	const question = row({ folder: "inbox", from: maya, date: NOW - hoursAgo * HOUR, messageId: `<q${n}@nw>`, subject: `Question ${n}`, ...over });
	if (replyAfterHours === null) return [question];
	const at = NOW - (hoursAgo - replyAfterHours) * HOUR;
	return [
		{ ...question, answered: true },
		row({ folder: "sent", from: ME, to: [maya], date: at, sentAt: at, messageId: `<a${n}@raven>`, inReplyTo: `<q${n}@nw>`, references: [`<q${n}@nw>`], subject: `Re: Question ${n}` }),
	];
}

function fixture(): Snapshot {
	uid = 1;
	return snapshot([
		...asked(1, 200, 2),
		...asked(2, 150, 4, { tzOffsetMin: 60 }),
		...asked(3, 20, null, { seen: false, tzOffsetMin: 120, hasAttachments: true, attachmentBytes: 48_000 }),
		row({ folder: "sent", from: ME, to: [priya], cc: [maya], date: NOW - 90 * HOUR, sentAt: NOW - 90 * HOUR, messageId: "<k1@raven>", subject: "Kickoff" }),
		row({ folder: "inbox", from: priya, date: NOW - 87 * HOUR, messageId: "<p1@fw>", inReplyTo: "<k1@raven>", references: ["<k1@raven>"], subject: "Re: Kickoff", answered: true }),
		row({ folder: "sent", from: ME, to: [priya], date: NOW - 72 * HOUR, sentAt: NOW - 72 * HOUR, messageId: "<k2@raven>", inReplyTo: "<p1@fw>", references: ["<k1@raven>", "<p1@fw>"], subject: "Re: Kickoff", preview: "Any update on the kickoff date?" }),
		row({ folder: "inbox", from: billing, date: NOW - 6 * HOUR, subject: "Invoice #1842", tzOffsetMin: -480 }),
		row({ folder: "inbox", from: ME, date: NOW - 5 * HOUR, subject: "Note to self" }),
	]);
}

describe("computePerson", () => {
	test("counts mail both ways inside the window, whatever the letter case", () => {
		const page = computePerson(fixture(), "Maya@Northwind.Example", OPTIONS);
		expect(page.person).toEqual(maya);
		expect(page.domain).toBe("northwind.example");
		expect(page.kind).toBe("person");
		expect(page.windowDays).toBe(30);
		expect(page.received).toBe(3);
		expect(page.unread).toBe(1);
		expect(page.sent).toBe(3);
		expect(page.lastAt).toBe(new Date(NOW - 20 * HOUR).toISOString());
	});

	test("the day bars add up to the totals", () => {
		const page = computePerson(fixture(), maya.address, OPTIONS);
		expect(page.days).toHaveLength(30);
		expect(page.days.reduce((n, d) => n + d.received, 0)).toBe(page.received);
		expect(page.days.reduce((n, d) => n + d.sent, 0)).toBe(page.sent);
		expect(page.days[page.days.length - 1]!.date).toBe("2026-09-24");
	});

	test("mail from the part day before the first bar is left out everywhere, so the totals still match the bars", () => {
		const early = NOW - 29 * 24 * HOUR - 18 * HOUR;
		const page = computePerson(
			snapshot([
				row({ folder: "inbox", from: maya, date: early, subject: "Too early", seen: false, hasAttachments: true, attachmentBytes: 5 }),
				row({ folder: "sent", from: ME, to: [maya], date: early + HOUR, sentAt: early + HOUR, subject: "Also too early" }),
				row({ folder: "inbox", from: maya, date: NOW - 29 * 24 * HOUR - 14 * HOUR, subject: "First day shown" }),
				row({ folder: "inbox", from: maya, date: NOW - 2 * HOUR, subject: "Today" }),
			]),
			maya.address,
			OPTIONS,
		);
		expect(page.days[0]!.date).toBe("2026-08-26");
		expect(page.received).toBe(2);
		expect(page.sent).toBe(0);
		expect(page.unread).toBe(0);
		expect(page.days.reduce((n, d) => n + d.received, 0)).toBe(2);
		expect(page.days.reduce((n, d) => n + d.sent, 0)).toBe(0);
		expect(page.days[0]!.received).toBe(1);
		expect(page.conversations.map((c) => c.subject)).not.toContain("Too early");
		expect(page.filesTotal).toBe(0);
	});

	test("a reply time says how many replies it rests on", () => {
		const page = computePerson(fixture(), maya.address, OPTIONS);
		expect(page.yourReply).toEqual({ medianMin: 180, samples: 2 });
		expect(page.theirReply).toEqual({ medianMin: null, samples: 0 });
	});

	test("too few replies give a count and no time", () => {
		expect(MIN_REPLY_SAMPLES).toBe(2);
		const page = computePerson(fixture(), priya.address, OPTIONS);
		expect(page.theirReply).toEqual({ medianMin: null, samples: 1 });
		expect(page.yourReply).toEqual({ medianMin: null, samples: 1 });
	});

	test("the numbers are the Overview's own numbers", () => {
		const overview = computeOverview(fixture(), OPTIONS);
		const sender = overview.senders.find((s) => s.address === maya.address)!;
		const page = computePerson(fixture(), maya.address, OPTIONS);
		expect(page.received).toBe(sender.count);
		expect(page.unread).toBe(sender.unread);
		expect(page.sent).toBe(sender.sentToThem);
		expect(page.yourReply!.medianMin).toBe(sender.yourReplyMedianMin);
		expect(page.clock!.offsetMin).toBe(sender.tzOffsetMin!);
		expect(page.needsReply).toEqual(overview.obligations.needsReply.filter((r) => r.from.address === maya.address));
		expect(page.days.map((d) => d.received)).toEqual(sender.daily);
	});

	test("open items are only this person's", () => {
		const mayaPage = computePerson(fixture(), maya.address, OPTIONS);
		expect(mayaPage.needsReply.map((r) => r.subject)).toEqual(["Question 3"]);
		expect(mayaPage.waitingOn).toEqual([]);
		const priyaPage = computePerson(fixture(), priya.address, OPTIONS);
		expect(priyaPage.needsReply).toEqual([]);
		expect(priyaPage.waitingOn.map((w) => w.to.address)).toEqual([priya.address]);
		expect(priyaPage.openDays).toBe(14);
	});

	test("the clock is the offset on their newest stamped mail, with that mail's date", () => {
		const page = computePerson(fixture(), maya.address, OPTIONS);
		expect(page.clock).toEqual({ offsetMin: 120, at: new Date(NOW - 20 * HOUR).toISOString() });
		expect(computePerson(fixture(), priya.address, OPTIONS).clock).toBeNull();
	});

	test("conversations are grouped, newest first, with who wrote last", () => {
		const page = computePerson(fixture(), maya.address, OPTIONS);
		expect(page.conversationsTotal).toBe(4);
		expect(page.conversations.map((c) => [c.subject, c.messages, c.lastFrom, c.unread])).toEqual([
			["Question 3", 1, "them", true],
			["Kickoff", 1, "you", false],
			["Re: Question 2", 2, "you", false],
			["Re: Question 1", 2, "you", false],
		]);
		expect(page.conversations[0]).toMatchObject({ folder: "INBOX", from: maya });
	});

	test("mail with files lists what they sent, with the size", () => {
		const page = computePerson(fixture(), maya.address, OPTIONS);
		expect(page.filesTotal).toBe(1);
		expect(page.files.map((f) => [f.subject, f.bytes])).toEqual([["Question 3", 48_000]]);
	});

	test("long lists are cut and say how many there were", () => {
		uid = 1;
		const many = Array.from({ length: PERSON_CONVERSATIONS + 5 }, (_, i) =>
			row({ folder: "inbox", from: maya, date: NOW - (i + 1) * HOUR, messageId: `<n${i}@nw>`, subject: `Note ${i}`, hasAttachments: true, attachmentBytes: 10 }),
		);
		const page = computePerson(snapshot(many), maya.address, OPTIONS);
		expect(page.conversations).toHaveLength(PERSON_CONVERSATIONS);
		expect(page.conversationsTotal).toBe(PERSON_CONVERSATIONS + 5);
		expect(page.conversations[0]!.subject).toBe("Note 0");
		expect(page.files).toHaveLength(PERSON_FILES);
		expect(page.filesTotal).toBe(PERSON_CONVERSATIONS + 5);
	});

	test("an automated sender gets counts and nothing about replies", () => {
		const page = computePerson(fixture(), billing.address, OPTIONS);
		expect(page.kind).toBe("machine");
		expect(page.received).toBe(1);
		expect(page.yourReply).toBeNull();
		expect(page.theirReply).toBeNull();
		expect(page.clock).toBeNull();
		expect(page.needsReply).toEqual([]);
		expect(page.waitingOn).toEqual([]);
	});

	test("a no-reply address is automated even when it never wrote", () => {
		expect(computePerson(fixture(), "no-reply@shop.example", OPTIONS).kind).toBe("machine");
	});

	test("your own address is never treated as the other person", () => {
		const page = computePerson(fixture(), "ME@raven.dev", OPTIONS);
		expect(page.kind).toBe("self");
		expect(page.yourReply).toBeNull();
		expect(page.theirReply).toBeNull();
		expect(page.clock).toBeNull();
		expect(page.needsReply).toEqual([]);
	});

	test("another of your signed-in mailboxes is also your own", () => {
		const page = computePerson(fixture(), maya.address, { ...OPTIONS, own: ["MAYA@northwind.example"] });
		expect(page.kind).toBe("self");
		expect(page.received).toBe(3);
		expect(page.yourReply).toBeNull();
		expect(page.needsReply).toEqual([]);
	});

	test("an address with no mail in the window comes back empty, named from the address", () => {
		const page = computePerson(fixture(), "sam.okafor@nowhere.example", OPTIONS);
		expect(page.kind).toBe("person");
		expect(page.received + page.sent).toBe(0);
		expect(page.lastAt).toBeNull();
		expect(page.person.address).toBe("sam.okafor@nowhere.example");
		expect(page.person.name.length).toBeGreaterThan(0);
		expect(page.conversations).toEqual([]);
		expect(page.yourReply).toEqual({ medianMin: null, samples: 0 });
	});

	test("someone you only wrote to takes the name you addressed them by", () => {
		uid = 1;
		const page = computePerson(
			snapshot([row({ folder: "sent", from: ME, to: [{ name: "Omar Haddad", address: "Omar@Harbor.example" }], date: NOW - HOUR, subject: "Quote" })]),
			"omar@harbor.example",
			OPTIONS,
		);
		expect(page.person).toEqual({ name: "Omar Haddad", address: "Omar@Harbor.example" });
		expect(page.sent).toBe(1);
		expect(page.received).toBe(0);
	});

	test("a truncated snapshot says so", () => {
		expect(computePerson(snapshot([], { truncated: true }), maya.address, OPTIONS).truncated).toBe(true);
	});
});
