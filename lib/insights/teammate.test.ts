import { describe, expect, test } from "bun:test";
import { computeOverview } from "@/lib/insights/metrics";
import { isTeammate } from "@/lib/insights/teammate";
import type { EnvelopeRow } from "@/lib/insights/types";
import { previewUids } from "@/lib/mail/preview-pick";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 8, 24, 15, 0);
const ME = { name: "Me", address: "me@acme.example" };
const TAM = { name: "Tam", address: "tam@acme.example" };
const CLIENT = { name: "Client", address: "client@northwind.example" };

function row(uid: number, partial: Partial<EnvelopeRow>): EnvelopeRow {
	return {
		id: `inbox:${uid}`,
		folder: "inbox",
		path: "INBOX",
		uid,
		date: NOW - 10 * HOUR,
		from: CLIENT,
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

const ask = (partial: Partial<EnvelopeRow> = {}) =>
	row(1, { messageId: "<a@nw>", subject: "Can you send the contract?", to: [ME, TAM], preview: "Could you send it over?", ...partial });
const reply = (partial: Partial<EnvelopeRow> = {}) =>
	row(2, {
		messageId: "<b@acme>",
		inReplyTo: "<a@nw>",
		references: ["<a@nw>"],
		subject: "Re: Can you send the contract?",
		date: NOW - 5 * HOUR,
		from: TAM,
		to: [CLIENT, ME],
		preview: "Here it is, attached.",
		...partial,
	});

function needs(rows: EnvelopeRow[], self = ME.address, now = NOW): string[] {
	const overview = computeOverview(
		{
			v: 1,
			account: self,
			fetchedAt: now,
			days: 30,
			inbox: { path: "INBOX", unseen: 0, total: rows.length },
			sent: { path: "Sent" },
			rows,
			truncated: false,
		},
		{ now, tz: "UTC", self: [self] },
	);
	return overview.obligations.needsReply.map((r) => r.from.address);
}

describe("a teammate answers first", () => {
	test("the thread leaves the list, with you in To or in Cc", () => {
		expect(needs([ask()])).toEqual([CLIENT.address]);
		expect(needs([ask(), reply()])).toEqual([]);
		expect(needs([ask(), reply({ to: [CLIENT], cc: [ME] })])).toEqual([]);
	});

	test("it stays when the reply asks something", () => {
		expect(needs([ask(), reply({ preview: "Attached. Can you countersign?" })])).toEqual([TAM.address]);
	});

	test.each([
		"Here it is. On Thu, 24 Sep 2026 at 05:00, Client <client@northwind.example> wrote: Could you send it over?",
		"Here it is. From: Client Sent: Thursday To: Me Subject: Can you send the contract? Could you send it over?",
		"Here it is: https://files.acme.example/c?id=4",
	])("a question in the quoted mail or a link doesn't count: %s", (preview) => {
		expect(needs([ask(), reply({ preview })])).toEqual([]);
	});

	test("it stays when the reply went only to you", () => {
		expect(needs([ask(), reply({ to: [ME], preview: "This one is yours." })])).toEqual([TAM.address]);
	});

	test("it stays when the reply's text is unknown", () => {
		expect(needs([ask(), reply({ preview: undefined })])).toEqual([TAM.address]);
	});

	test("it stays when a teammate starts the thread", () => {
		expect(needs([reply({ inReplyTo: undefined, references: [] })])).toEqual([TAM.address]);
	});

	test("it comes back when the outsider writes again", () => {
		const again = row(3, { messageId: "<c@nw>", inReplyTo: "<b@acme>", references: ["<a@nw>", "<b@acme>"], date: NOW - HOUR, preview: "One more thing." });
		expect(needs([ask(), reply(), again])).toEqual([CLIENT.address]);
	});

	test("people on a shared provider are not a team", () => {
		const me = { address: "me@gmail.com" };
		const friend = { address: "friend@gmail.com" };
		expect(needs([ask({ to: [me, friend] }), reply({ from: friend, to: [CLIENT, me] })], me.address)).toEqual([friend.address]);
	});
});

test("isTeammate: same domain, not you, not a shared provider", () => {
	expect(isTeammate("Tam@ACME.example", [ME.address])).toBe(true);
	expect(isTeammate("ME@acme.example", [ME.address])).toBe(false);
	expect(isTeammate(CLIENT.address, [ME.address])).toBe(false);
	expect(isTeammate("friend@yahoo.co.uk", ["me@yahoo.co.uk"])).toBe(false);
});

test("a teammate's reply keeps its preview when newer mail pushes it out of the newest ones", () => {
	const newer = Array.from({ length: 40 }, (_, i) => row(100 + i, {}));
	const picked = previewUids([ask(), reply(), ...newer], "inbox", [ME.address]);
	expect(picked.has(2)).toBe(true);
	expect(picked.has(1)).toBe(false);
	expect(picked.size).toBe(16);
});
