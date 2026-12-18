import { describe, expect, test } from "bun:test";
import type { EnvelopeRow } from "@/lib/insights/types";
import { currentCards, hideKey, isCurrent, lifeMail, mergeCards, momentMs, toCards } from "./cards";
import { LIFE_LIMITS, type LifeCard, type LifeFact, type LifeMail } from "./types";

const NOW = Date.parse("2027-03-01T12:00:00Z");
const TODAY = "2027-03-01";
const DAY = 86_400_000;

let uid = 0;

function mail(over: Partial<LifeMail> & { ago?: number; address?: string } = {}): LifeMail {
	uid += 1;
	const { ago = 1, address = "orders@shop.example", ...rest } = over;
	return {
		folder: "INBOX",
		uid: String(uid),
		subject: "Subject",
		from: { name: "Shop", address },
		date: new Date(NOW - ago * DAY).toISOString(),
		...rest,
	};
}

function card(fact: LifeFact, over: Parameters<typeof mail>[0] = {}): LifeCard {
	return toCards(mail(over), [fact])[0]!;
}

const pack = (over: Partial<Extract<LifeFact, { kind: "package" }>> = {}, m: Parameters<typeof mail>[0] = {}) =>
	card({ kind: "package", basis: "text", tracking: "SL4482019375GB", ...over }, m);
const fly = (over: Partial<Extract<LifeFact, { kind: "flight" }>> = {}, m: Parameters<typeof mail>[0] = {}) =>
	card({ kind: "flight", basis: "markup", flight: "NW 417", from: "LHR", to: "JFK", departs: { date: "2027-03-04", time: "10:25", offsetMin: 0 }, ...over }, m);
const bill = (over: Partial<Extract<LifeFact, { kind: "bill" }>> = {}, m: Parameters<typeof mail>[0] = {}) =>
	card({ kind: "bill", basis: "text", due: { date: "2027-03-10" }, ...over }, m);

describe("lifeMail", () => {
	const row: EnvelopeRow = {
		id: "inbox:7",
		folder: "inbox",
		path: "INBOX/Orders",
		uid: 7,
		date: NOW,
		from: { name: "  DHL Express ", address: "noreply@random-domain.example" },
		to: [],
		cc: [],
		subject: "Your order has shipped",
		messageId: "<a@b>",
		references: [],
		seen: true,
		flagged: false,
		answered: false,
		size: 1,
		hasAttachments: false,
		attachmentBytes: 0,
		hasCalendar: false,
		autoSubmitted: false,
		bulk: false,
		preview: "secret preview text",
	};

	test("carries the real sender and the place of the mail, and nothing of its body", () => {
		expect(lifeMail(row)).toEqual({
			folder: "INBOX/Orders",
			uid: "7",
			messageId: "<a@b>",
			subject: "Your order has shipped",
			from: { name: "DHL Express", address: "noreply@random-domain.example" },
			date: new Date(NOW).toISOString(),
		});
	});

	test("a sender with no name is shown by address", () => {
		expect(lifeMail({ ...row, from: { address: "x@y.example" } }).from).toEqual({ name: "x@y.example", address: "x@y.example" });
	});

	test("a brand named in the markup never replaces the sender", () => {
		const [made] = toCards(lifeMail(row), [{ kind: "package", basis: "markup", tracking: "SL4482019375GB", carrier: "FedEx" }]);
		expect(made!.mail.from).toEqual({ name: "DHL Express", address: "noreply@random-domain.example" });
		expect(made).toMatchObject({ carrier: "FedEx" });
	});
});

describe("mergeCards", () => {
	test("a later mail about the same package updates it and keeps what the first one said", () => {
		const first = pack({ basis: "markup", status: "shipped", carrier: "Swiftline", item: "Headphones", order: "SH-1" }, { ago: 3 });
		const later = pack({ status: "delivered" }, { ago: 0.5, subject: "Delivered" });
		const [merged, ...rest] = mergeCards([later, first]);
		expect(rest).toEqual([]);
		expect(merged).toMatchObject({ status: "delivered", carrier: "Swiftline", item: "Headphones", order: "SH-1", tracking: "SL4482019375GB" });
		expect(merged!.mail).toEqual(later.mail);
		expect(merged!.id).toBe(later.id);
	});

	test("a later mail with no status keeps the status already known", () => {
		const [merged] = mergeCards([pack({ status: "out" }, { ago: 2 }), pack({ status: undefined, carrier: "Swiftline" }, { ago: 1 })]);
		expect(merged).toMatchObject({ status: "out", carrier: "Swiftline" });
	});

	test("packages are tied by order number too", () => {
		const cards = [pack({ tracking: undefined, order: "A-1" }, { ago: 3 }), pack({ tracking: "TRK00000001", order: "A-1" }, { ago: 1 })];
		expect(mergeCards(cards)).toHaveLength(1);
	});

	test("the same number from another sender is another package", () => {
		expect(mergeCards([pack({}, { address: "a@shop.example" }), pack({}, { address: "a@other.example" })])).toHaveLength(2);
		expect(mergeCards([pack({}, { address: "orders@shop.example" }), pack({}, { address: "SHIPPING@SHOP.EXAMPLE" })])).toHaveLength(1);
	});

	test("a newer mail about the same booking replaces the flight whole", () => {
		const booked = fly({ confirmation: "K7RQ2M" }, { ago: 5, address: "a@air.example" });
		const moved = fly({ confirmation: "K7RQ2M", departs: { date: "2027-03-05", time: "07:10", offsetMin: 0 } }, { ago: 1, address: "b@air.example" });
		expect(mergeCards([booked, moved])).toEqual([moved]);
		expect(mergeCards([moved, booked])).toEqual([moved]);
	});

	test("the same flight on the same day with no code is one flight, another day is another", () => {
		expect(mergeCards([fly({}, { ago: 4 }), fly({ confirmation: "K7RQ2M" }, { ago: 2 })])).toHaveLength(1);
		expect(mergeCards([fly(), fly({ departs: { date: "2027-03-11" } })])).toHaveLength(2);
		expect(mergeCards([fly(), fly({ flight: "NW 418" })])).toHaveLength(2);
	});

	test("the same bill twice is one bill, another due day or amount is another", () => {
		const amount = { value: "82.10", currency: "£" };
		expect(mergeCards([bill({}, { ago: 6 }), bill({ amount }, { ago: 2 })])).toHaveLength(1);
		expect(mergeCards([bill(), bill({ due: { date: "2027-04-10" } })])).toHaveLength(2);
		expect(mergeCards([bill({ amount }), bill({ amount: { value: "9.99", currency: "£" } })])).toHaveLength(2);
		expect(mergeCards([bill({}, { address: "a@one.example" }), bill({}, { address: "a@two.example" })])).toHaveLength(2);
	});

	test("kinds never merge with each other", () => {
		expect(mergeCards([pack(), fly(), bill()])).toHaveLength(3);
	});
});

describe("what is still current", () => {
	test("a flight with a stated zone goes at its real departure time", () => {
		const departs = { date: "2027-03-01", time: "14:00", offsetMin: 60 };
		const at = momentMs(departs)!;
		expect(at).toBe(Date.parse("2027-03-01T13:00:00Z"));
		expect(isCurrent(fly({ departs }), at - 1, TODAY)).toBe(true);
		expect(isCurrent(fly({ departs }), at, TODAY)).toBe(true);
		expect(isCurrent(fly({ departs }), at + 1, TODAY)).toBe(false);
	});

	test("a flight with no zone stays through its day and goes the next", () => {
		const departs = { date: "2027-03-01", time: "06:00" };
		expect(momentMs(departs)).toBeUndefined();
		expect(isCurrent(fly({ departs }), NOW, "2027-02-28")).toBe(true);
		expect(isCurrent(fly({ departs }), NOW, "2027-03-01")).toBe(true);
		expect(isCurrent(fly({ departs }), NOW, "2027-03-02")).toBe(false);
	});

	test("a bill stays until three days after it was due", () => {
		const due = (date: string) => isCurrent(bill({ due: { date } }), NOW, TODAY);
		expect(due("2027-06-01")).toBe(true);
		expect(due("2027-03-01")).toBe(true);
		expect(due("2027-02-26")).toBe(true);
		expect(due("2027-02-25")).toBe(false);
	});

	test("a package stays 14 days from its last mail", () => {
		expect(isCurrent(pack({}, { ago: 13.9 }), NOW, TODAY)).toBe(true);
		expect(isCurrent(pack({}, { ago: 14.1 }), NOW, TODAY)).toBe(false);
	});

	test("a delivered package stays two days", () => {
		expect(isCurrent(pack({ status: "delivered" }, { ago: 1.9 }), NOW, TODAY)).toBe(true);
		expect(isCurrent(pack({ status: "delivered" }, { ago: 2.1 }), NOW, TODAY)).toBe(false);
	});

	test("a package expected on a later day stays past the 14 days, until that day has gone", () => {
		expect(isCurrent(pack({ arrives: { date: "2027-03-20" } }, { ago: 25 }), NOW, TODAY)).toBe(true);
		expect(isCurrent(pack({ arrives: { date: "2027-03-01" } }, { ago: 25 }), NOW, TODAY)).toBe(true);
		expect(isCurrent(pack({ arrives: { date: "2027-02-28" } }, { ago: 25 }), NOW, TODAY)).toBe(false);
	});

	test("today is the viewer's day, not the server's", () => {
		const late = Date.parse("2027-03-01T23:30:00Z");
		const departs = { date: "2027-03-01" };
		expect(currentCards([fly({ departs })], late, "UTC")).toHaveLength(1);
		expect(currentCards([fly({ departs })], late, "Asia/Tokyo")).toHaveLength(0);
		expect(currentCards([fly({ departs })], late, "America/Los_Angeles")).toHaveLength(1);
	});
});

describe("currentCards", () => {
	test("out for delivery first, then by day, then packages with no day, newest mail first", () => {
		const cards = [
			pack({ tracking: "OLDER0000001" }, { ago: 5, subject: "older" }),
			bill({ due: { date: "2027-03-10" } }, { subject: "bill" }),
			pack({ tracking: "NEWER0000001" }, { ago: 1, subject: "newer" }),
			fly({ departs: { date: "2027-03-04", time: "10:25", offsetMin: 0 } }, { subject: "flight" }),
			pack({ tracking: "DATED0000001", arrives: { date: "2027-03-02" } }, { subject: "dated" }),
			pack({ tracking: "DONE00000001", status: "delivered", arrives: { date: "2027-02-28" } }, { ago: 1, subject: "delivered" }),
			pack({ tracking: "OUT000000001", status: "out" }, { ago: 3, subject: "out" }),
		];
		expect(currentCards(cards, NOW, "UTC").map((c) => c.mail.subject)).toEqual(["out", "dated", "flight", "bill", "newer", "delivered", "older"]);
	});

	test("stale cards are dropped and the list is capped", () => {
		const gone = fly({ departs: { date: "2027-02-01", time: "10:00", offsetMin: 0 } });
		const many = Array.from({ length: 30 }, (_, n) => pack({ tracking: `TRACK${String(n).padStart(7, "0")}` }));
		const out = currentCards([gone, ...many], NOW, "UTC");
		expect(out).toHaveLength(LIFE_LIMITS.cards);
		expect(out.includes(gone)).toBe(false);
	});

	test("the input is not reordered", () => {
		const cards = [bill(), pack({ status: "out" })];
		const copy = [...cards];
		currentCards(cards, NOW, "UTC");
		expect(cards).toEqual(copy);
	});
});

describe("hideKey", () => {
	test("a hidden package stays hidden when a later mail updates it", () => {
		const first = pack({ status: "shipped" }, { ago: 3 });
		const [merged] = mergeCards([first, pack({ status: "out" }, { ago: 1 })]);
		expect(hideKey(merged!)).toBe(hideKey(first));
		expect(hideKey(first)).toBe("package:shop.example:SL4482019375GB");
	});

	test("different things have different keys", () => {
		const keys = [
			pack(),
			pack({ tracking: "OTHER0000001" }),
			pack({}, { address: "a@other.example" }),
			pack({ tracking: undefined, order: "A-1" }),
			fly(),
			fly({ departs: { date: "2027-03-11" } }),
			fly({ flight: "NW 418" }),
			bill(),
			bill({ due: { date: "2027-04-10" } }),
			bill({ amount: { value: "82.10", currency: "£" } }),
		].map(hideKey);
		expect(new Set(keys).size).toBe(keys.length);
	});
});
