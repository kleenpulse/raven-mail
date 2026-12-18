import { describe, expect, test } from "bun:test";
import type { EnvelopeRow } from "@/lib/insights/types";
import { lifeCandidates } from "./candidates";
import { LIFE_LIMITS } from "./types";

let uid = 0;

function row(subject: string, over: Partial<EnvelopeRow> = {}): EnvelopeRow {
	uid += 1;
	return {
		id: `inbox:${uid}`,
		folder: "inbox",
		path: "INBOX",
		uid,
		date: 1_800_000_000_000 + uid * 1000,
		from: { name: "Shop", address: "orders@shop.example" },
		to: [],
		cc: [],
		subject,
		references: [],
		seen: true,
		flagged: false,
		answered: false,
		size: 100,
		hasAttachments: false,
		attachmentBytes: 0,
		hasCalendar: false,
		autoSubmitted: false,
		bulk: false,
		...over,
	};
}

const self = ["me@home.example"];

describe("lifeCandidates", () => {
	test.each([
		"Your order has shipped",
		"Out for delivery",
		"Your headphones are on the way",
		"Arriving tomorrow",
		"Your e-ticket and itinerary",
		"Booking confirmed",
		"Your flight to Lisbon",
		"Invoice 1842",
		"Your electricity bill is ready",
		"Payment due soon",
		"Your statement is ready",
	])("%p is worth reading", (subject) => {
		expect(lifeCandidates([row(subject)], { self }).rows).toHaveLength(1);
	});

	test.each(["Lunch Thursday?", "Q3 roadmap", "Weekly roundup", "Re: notes", "Reorder soon", "Billboard news", ""])(
		"%p is not read",
		(subject) => {
			expect(lifeCandidates([row(subject)], { self }).rows).toEqual([]);
		},
	);

	test("only Inbox mail from someone else is read", () => {
		const rows = [
			row("Your order has shipped", { folder: "sent", path: "Sent" }),
			row("Your order has shipped", { from: { address: "ME@home.example" } }),
			row("Your order has shipped", { from: { address: "" } }),
			row("Your order has shipped"),
		];
		expect(lifeCandidates(rows, { self }).rows.map((r) => r.id)).toEqual([rows[3]!.id]);
	});

	test("the newest are read first, and the rest are counted as skipped", () => {
		const rows = Array.from({ length: LIFE_LIMITS.read + 7 }, (_, n) => row(`Invoice ${n}`));
		const picked = lifeCandidates(rows, { self });
		expect(picked.rows).toHaveLength(LIFE_LIMITS.read);
		expect(picked.skipped).toBe(7);
		expect(picked.rows[0]!.id).toBe(rows.at(-1)!.id);
		expect(picked.rows.every((r, n, all) => n === 0 || all[n - 1]!.date >= r.date)).toBe(true);
	});

	test("a very long subject does not slow the pick", () => {
		const started = performance.now();
		lifeCandidates([row(`${"on the ".repeat(50_000)}way`)], { self });
		expect(performance.now() - started).toBeLessThan(200);
	});
});
