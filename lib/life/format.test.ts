import { describe, expect, test } from "bun:test";
import { amountLabel, dayLabel, lifeView, offsetLabel, whenLabel } from "./format";
import type { LifeCard, LifeFact } from "./types";

const TODAY = "2027-03-01";
const mail = { folder: "INBOX", uid: "1", subject: "s", from: { name: "Shop", address: "a@shop.example" }, date: "2027-02-28T10:00:00.000Z" };
const card = (fact: LifeFact): LifeCard => ({ ...fact, id: "INBOX:1:0", mail });

describe("labels", () => {
	test("a day is written the same way in every zone", () => {
		expect(dayLabel("2027-03-04", TODAY)).toBe("Thu 4 Mar");
		expect(dayLabel("2028-01-02", TODAY)).toBe("Sun 2 Jan 2028");
		expect(dayLabel("2027-12-31", TODAY)).toBe("Fri 31 Dec");
	});

	test.each([
		["2027-03-01", "today"],
		["2027-03-02", "tomorrow"],
		["2027-02-28", "yesterday"],
		["2027-03-10", "in 9 days"],
		["2027-02-26", "3 days ago"],
		["2028-03-01", "in 366 days"],
	])("%s is %s", (date, label) => {
		expect(whenLabel(date, TODAY)).toBe(label);
	});

	test.each([
		[0, "UTC"],
		[60, "UTC+01:00"],
		[-300, "UTC-05:00"],
		[330, "UTC+05:30"],
		[-570, "UTC-09:30"],
		[840, "UTC+14:00"],
	])("an offset of %d minutes is %s", (offset, label) => {
		expect(offsetLabel(offset)).toBe(label);
	});

	test.each([
		[{ value: "82.10", currency: "£" }, "£82.10"],
		[{ value: "1234567.50", currency: "$" }, "$1,234,567.50"],
		[{ value: "48", currency: "€" }, "€48"],
		[{ value: "82.10", currency: "GBP" }, "82.10 GBP"],
		[{ value: "1200", currency: "USD" }, "1,200 USD"],
		[{ value: "0.07", currency: "USD" }, "0.07 USD"],
		[{ value: "999", currency: "USD" }, "999 USD"],
	])("%p is shown as %s", (amount, label) => {
		expect(amountLabel(amount)).toBe(label);
	});
});

describe("lifeView", () => {
	test("a full package", () => {
		const view = lifeView(
			card({
				kind: "package",
				basis: "markup",
				status: "shipped",
				tracking: "SL4482019375GB",
				carrier: "Swiftline",
				order: "SH-48213",
				item: "Aria wireless headphones",
				arrives: { date: "2027-03-03", time: "18:00", offsetMin: 60 },
			}),
			TODAY,
		);
		expect(view).toEqual({
			label: "On the way",
			title: "Aria wireless headphones",
			lines: ["Expected Wed 3 Mar, in 2 days", "Swiftline, tracking SL4482019375GB", "Order SH-48213"],
			copy: { label: "Copy tracking number", value: "SL4482019375GB" },
		});
	});

	test("a package says only what is known", () => {
		expect(lifeView(card({ kind: "package", basis: "text", order: "9931" }), TODAY)).toEqual({
			label: "Package",
			title: "Order 9931",
			lines: [],
			copy: undefined,
		});
		expect(lifeView(card({ kind: "package", basis: "text", status: "delivered", tracking: "TRK00000001" }), TODAY)).toMatchObject({
			label: "Delivered",
			title: "Package",
			lines: ["Tracking TRK00000001"],
		});
		expect(lifeView(card({ kind: "package", basis: "markup", status: "out", order: "A-1", carrier: "Swiftline" }), TODAY)).toMatchObject({
			label: "Out for delivery",
			lines: ["Swiftline"],
		});
		expect(lifeView(card({ kind: "package", basis: "markup", status: "ordered", order: "A-1" }), TODAY).label).toBe("Ordered");
	});

	test("a flight shows the time as written and says which zone it is in", () => {
		const view = lifeView(
			card({
				kind: "flight",
				basis: "markup",
				flight: "NW 417",
				from: "LHR",
				to: "JFK",
				departs: { date: "2027-03-04", time: "22:25", offsetMin: -480 },
				confirmation: "K7RQ2M",
			}),
			TODAY,
		);
		expect(view).toEqual({
			label: "Flight",
			title: "NW 417, LHR to JFK",
			lines: ["Departs Thu 4 Mar at 22:25, in 3 days", "Time as the mail gives it, UTC-08:00", "Confirmation K7RQ2M"],
			copy: { label: "Copy confirmation code", value: "K7RQ2M" },
		});
	});

	test("a flight time with no zone says so, and a day with no time adds nothing", () => {
		const noZone = lifeView(card({ kind: "flight", basis: "markup", departs: { date: "2027-03-04", time: "10:25" } }), TODAY);
		expect(noZone).toEqual({
			label: "Flight",
			title: "Flight",
			lines: ["Departs Thu 4 Mar at 10:25, in 3 days", "Time as the mail gives it, zone not stated"],
			copy: undefined,
		});
		const dayOnly = lifeView(card({ kind: "flight", basis: "markup", flight: "NW 417", from: "LHR", departs: { date: "2027-03-01" } }), TODAY);
		expect(dayOnly).toMatchObject({ title: "NW 417", lines: ["Departs Mon 1 Mar, today"] });
	});

	test("a bill shows the amount as written, and says when it is late", () => {
		expect(lifeView(card({ kind: "bill", basis: "text", due: { date: "2027-03-10" }, amount: { value: "82.10", currency: "£" } }), TODAY)).toEqual({
			label: "Mail says a bill is due",
			title: "£82.10",
			lines: ["Due Wed 10 Mar, in 9 days"],
		});
		expect(lifeView(card({ kind: "bill", basis: "markup", due: { date: "2027-03-01" } }), TODAY)).toEqual({
			label: "Bill due",
			title: "Bill",
			lines: ["Due Mon 1 Mar, today"],
		});
		expect(lifeView(card({ kind: "bill", basis: "markup", due: { date: "2027-02-27" } }), TODAY)).toEqual({
			label: "Bill, was due",
			title: "Bill",
			lines: ["Was due Sat 27 Feb, 2 days ago"],
		});
		expect(lifeView(card({ kind: "bill", basis: "text", due: { date: "2027-02-27" } }), TODAY).label).toBe("Mail says a bill was due");
	});
});
