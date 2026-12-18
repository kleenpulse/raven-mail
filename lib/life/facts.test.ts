import { describe, expect, test } from "bun:test";
import { toCards } from "./cards";
import { factsFrom, settle } from "./facts";
import { lifeView } from "./format";
import { LIFE_LIMITS, type BillFact, type FlightFact, type LifeFact, type PackageFact } from "./types";

const ld = (...blocks: unknown[]) => blocks.map((data) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`).join("");

const pack = (over: Partial<PackageFact> = {}): PackageFact => ({ kind: "package", basis: "markup", tracking: "SL4482019375GB", ...over });
const fly = (over: Partial<FlightFact> = {}): FlightFact => ({
	kind: "flight",
	basis: "markup",
	flight: "NW 417",
	departs: { date: "2027-03-04", time: "10:25", offsetMin: 0 },
	...over,
});
const bill = (over: Partial<BillFact> = {}): BillFact => ({ kind: "bill", basis: "markup", due: { date: "2027-03-28" }, ...over });

describe("settle", () => {
	test("two blocks about one package become one fact with every field", () => {
		expect(settle([pack({ order: "SH-48213", status: "shipped" }), pack({ carrier: "Swiftline", item: "Headphones" })])).toEqual([
			pack({ order: "SH-48213", status: "shipped", carrier: "Swiftline", item: "Headphones" }),
		]);
	});

	test("packages are tied by tracking number or by order number", () => {
		expect(settle([pack({ tracking: undefined, order: "A-1" }), pack({ order: "A-1" })])).toHaveLength(1);
		expect(settle([pack({ tracking: "AAAA11112222" }), pack({ tracking: "BBBB33334444" })])).toHaveLength(2);
	});

	test("two blocks that disagree about one package drop it", () => {
		expect(settle([pack({ carrier: "Swiftline" }), pack({ carrier: "Parcelway" })])).toEqual([]);
		expect(settle([pack({ arrives: { date: "2027-03-04" } }), pack({ arrives: { date: "2027-03-09" } })])).toEqual([]);
	});

	test("a third block cannot bring a dropped package back", () => {
		expect(settle([pack({ carrier: "Swiftline" }), pack({ carrier: "Parcelway" }), pack({ carrier: "Swiftline" })])).toEqual([]);
	});

	test("two legs are two flights, the same leg twice is one", () => {
		const back = fly({ flight: "NW 418", departs: { date: "2027-03-11", time: "16:00", offsetMin: -300 } });
		expect(settle([fly(), back, fly()])).toEqual([fly(), back]);
	});

	test("one flight with two different times is dropped", () => {
		expect(settle([fly(), fly({ departs: { date: "2027-03-04", time: "12:00", offsetMin: 0 } })])).toEqual([]);
	});

	test("two invoices that disagree give no bill, two that agree give one", () => {
		expect(settle([bill({ amount: { value: "82.10", currency: "GBP" } }), bill({ amount: { value: "9.99", currency: "GBP" } })])).toEqual([]);
		expect(settle([bill(), bill({ due: { date: "2027-04-28" } })])).toEqual([]);
		expect(settle([bill(), bill({ amount: { value: "82.10", currency: "GBP" } })])).toEqual([bill({ amount: { value: "82.10", currency: "GBP" } })]);
	});

	test("a dropped fact does not take the others with it", () => {
		expect(settle([bill(), fly(), bill({ due: { date: "2027-04-28" } }), pack()])).toEqual([fly(), pack()]);
	});

	test("one mail gives at most a few facts", () => {
		const many: LifeFact[] = Array.from({ length: 30 }, (_, n) => pack({ tracking: `TRACK${String(n).padStart(6, "0")}` }));
		expect(settle(many)).toHaveLength(LIFE_LIMITS.perMail);
	});
});

describe("factsFrom", () => {
	const parcel = { "@type": "ParcelDelivery", trackingNumber: "SL4482019375GB", carrier: "Swiftline" };
	const invoice = (price: string) => ({ "@type": "Invoice", paymentDueDate: "2027-03-28", totalPaymentDue: { price, priceCurrency: "GBP" } });

	test("the mail's data wins over its words for the same kind of thing", () => {
		const facts = factsFrom({ subject: "Your order has shipped", html: ld(parcel), text: "Tracking: 1Z999AA10123456784" });
		expect(facts).toEqual([pack({ carrier: "Swiftline" })]);
	});

	test("words still add a kind the data does not have", () => {
		const facts = factsFrom({ subject: "Invoice: your order has shipped", html: ld(parcel), text: "Due date: 2027-01-05" });
		expect(facts.map((f) => [f.kind, f.basis])).toEqual([
			["package", "markup"],
			["bill", "text"],
		]);
	});

	test("when the data disagrees with itself, the words do not fill the gap", () => {
		const facts = factsFrom({
			subject: "Your invoice",
			html: ld(invoice("82.10"), invoice("9.99")),
			text: "Amount due: £82.10\nDue date: 28 March 2027",
		});
		expect(facts).toEqual([]);
	});

	test("with no plain part, the words come from the HTML", () => {
		const html = "<p>Your bill is ready.</p><p>Amount due: &pound;82.10</p><p>Due date: 28 March 2027</p>";
		expect(factsFrom({ subject: "Your electricity bill", html })).toEqual([
			{ kind: "bill", basis: "text", due: { date: "2027-03-28" }, amount: { value: "82.10", currency: "£" } },
		]);
	});

	test("an address in a markup name never reaches the words of the card", () => {
		const hostile = {
			"@type": "ParcelDelivery",
			trackingNumber: "1Z999AA10123456784",
			carrier: { name: "Pay now at evil.example/x" },
			itemShipped: { name: "<img src=x onerror=1> https://evil.example" },
		};
		const facts = factsFrom({ subject: "Your order has shipped", html: ld(hostile) });
		expect(facts).toEqual([{ kind: "package", basis: "markup", tracking: "1Z999AA10123456784" }]);
		const mail = { folder: "INBOX", uid: "1", subject: "Your order has shipped", from: { name: "Parcel Desk", address: "fees@parcel-desk.example" }, date: "2027-03-01T00:00:00.000Z" };
		const [view] = toCards(mail, facts).map((card) => lifeView(card, "2027-03-01"));
		expect(view).toEqual({
			label: "Package",
			title: "Package",
			lines: ["Tracking 1Z999AA10123456784"],
			copy: { label: "Copy tracking number", value: "1Z999AA10123456784" },
		});
	});

	test("a mail with nothing in it gives nothing", () => {
		expect(factsFrom({ subject: "" })).toEqual([]);
		expect(factsFrom({ subject: "Hello", html: "", text: "" })).toEqual([]);
	});

	test.each([
		["half a tag", "<scr"],
		["a cut-off block", '<script type="application/ld+json">{"@type":"Invoice","paymentDueDate":"2027-03-'],
		["bytes that are not text", "\u0000\uffff\ud800".repeat(5000)],
		["a block of brackets", `<script type="application/ld+json">${"[{".repeat(5000)}</script>`],
		["an entity storm", "&#99999999999;".repeat(20_000)],
	])("%s never throws", (_, html) => {
		expect(factsFrom({ subject: "Your invoice has shipped", html })).toEqual([]);
	});
});
