import { describe, expect, test } from "bun:test";
import { cleanText, ldBlocks, parseMoment, plainName, readMarkup } from "./markup";
import { LIFE_LIMITS } from "./types";

const ld = (data: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head><body><p>Hi</p></body></html>`;

const parcel = {
	"@context": "http://schema.org",
	"@type": "ParcelDelivery",
	trackingNumber: "sl4482019375gb",
	carrier: { "@type": "Organization", name: "Swiftline" },
	expectedArrivalUntil: "2027-03-04T18:00:00+01:00",
	itemShipped: { "@type": "Product", name: "Aria wireless headphones" },
	partOfOrder: { "@type": "Order", orderNumber: "SH-48213", orderStatus: "http://schema.org/OrderInTransit" },
};

const flight = {
	"@context": "http://schema.org",
	"@type": "FlightReservation",
	reservationNumber: "K7RQ2M",
	reservationFor: {
		"@type": "Flight",
		flightNumber: "417",
		airline: { "@type": "Airline", name: "Northwind Air", iataCode: "NW" },
		departureAirport: { "@type": "Airport", iataCode: "LHR" },
		arrivalAirport: { "@type": "Airport", iataCode: "JFK" },
		departureTime: "2027-03-04T10:25:00+00:00",
		arrivalTime: "2027-03-04T13:40:00-05:00",
	},
};

const invoice = {
	"@context": "http://schema.org",
	"@type": "Invoice",
	paymentDueDate: "2027-03-28",
	paymentStatus: "http://schema.org/PaymentDue",
	totalPaymentDue: { "@type": "PriceSpecification", price: "82.10", priceCurrency: "GBP" },
};

describe("real shapes", () => {
	test("a ParcelDelivery gives the tracking number, carrier, item, order and day", () => {
		expect(readMarkup(ld(parcel))).toEqual([
			{
				kind: "package",
				basis: "markup",
				status: "shipped",
				tracking: "SL4482019375GB",
				order: "SH-48213",
				carrier: "Swiftline",
				item: "Aria wireless headphones",
				arrives: { date: "2027-03-04", time: "18:00", offsetMin: 60 },
			},
		]);
	});

	test("a FlightReservation gives the flight, the airports, both times and the code", () => {
		expect(readMarkup(ld(flight))).toEqual([
			{
				kind: "flight",
				basis: "markup",
				departs: { date: "2027-03-04", time: "10:25", offsetMin: 0 },
				flight: "NW 417",
				from: "LHR",
				to: "JFK",
				arrives: { date: "2027-03-04", time: "13:40", offsetMin: -300 },
				confirmation: "K7RQ2M",
			},
		]);
	});

	test("an Invoice gives the due day and the amount with its currency code", () => {
		expect(readMarkup(ld(invoice))).toEqual([
			{ kind: "bill", basis: "markup", due: { date: "2027-03-28" }, amount: { value: "82.10", currency: "GBP" } },
		]);
	});

	test("an Order with a delivery inside it is one package", () => {
		const order = {
			"@type": "Order",
			orderNumber: "#112-3456789",
			orderStatus: "OrderProcessing",
			acceptedOffer: { "@type": "Offer", itemOffered: { "@type": "Product", name: "Desk lamp" } },
			orderDelivery: { "@type": "ParcelDelivery", trackingNumber: "1Z999AA10123456784", provider: "Parcelway" },
		};
		expect(readMarkup(ld(order))).toEqual([
			{
				kind: "package",
				basis: "markup",
				status: "ordered",
				tracking: "1Z999AA10123456784",
				order: "112-3456789",
				carrier: "Parcelway",
				item: "Desk lamp",
			},
		]);
	});

	test("an Order with no delivery is a package only once it is on the way or delivered", () => {
		const order = (orderStatus: string) => readMarkup(ld({ "@type": "Order", orderNumber: "A-1001", orderStatus }));
		expect(order("OrderProcessing")).toEqual([]);
		expect(order("OrderPaymentDue")).toEqual([]);
		expect(order("OrderInTransit")).toEqual([{ kind: "package", basis: "markup", status: "shipped", order: "A-1001" }]);
		expect(order("OrderDelivered")).toEqual([{ kind: "package", basis: "markup", status: "delivered", order: "A-1001" }]);
	});

	test.each(["OrderCancelled", "OrderReturned", "http://schema.org/OrderProblem"])("%s is not a package", (orderStatus) => {
		expect(readMarkup(ld({ ...parcel, partOfOrder: { ...parcel.partOfOrder, orderStatus } }))).toEqual([]);
	});

	test("a package needs a tracking number or an order number", () => {
		expect(readMarkup(ld({ "@type": "ParcelDelivery", carrier: "Swiftline", expectedArrivalUntil: "2027-03-04" }))).toEqual([]);
	});

	test("a status the reader does not know leaves the status out", () => {
		const [fact] = readMarkup(ld({ "@type": "ParcelDelivery", trackingNumber: "SL4482019375GB" }));
		expect(fact).toEqual({ kind: "package", basis: "markup", tracking: "SL4482019375GB" });
	});

	test("a flight number that already holds the airline is read as one code", () => {
		const whole = { ...flight, reservationFor: { ...flight.reservationFor, flightNumber: "nw417", airline: undefined } };
		expect(readMarkup(ld(whole))[0]).toMatchObject({ flight: "NW 417" });
	});

	test("a flight with no departure time is not a card", () => {
		const none = { ...flight, reservationFor: { ...flight.reservationFor, departureTime: "next Tuesday" } };
		expect(readMarkup(ld(none))).toEqual([]);
	});

	test("a cancelled flight is not a card", () => {
		expect(readMarkup(ld({ ...flight, reservationStatus: "http://schema.org/ReservationCancelled" }))).toEqual([]);
	});

	test.each(["http://schema.org/PaymentComplete", "PaymentAutomaticallyApplied", "Paid"])("a bill marked %s is not a card", (paymentStatus) => {
		expect(readMarkup(ld({ ...invoice, paymentStatus }))).toEqual([]);
	});

	test("a bill with no due day is not a card", () => {
		expect(readMarkup(ld({ ...invoice, paymentDueDate: undefined }))).toEqual([]);
	});

	test("a number amount keeps its digits and is not rounded", () => {
		const amount = (price: unknown, priceCurrency: unknown = "USD") =>
			readMarkup(ld({ ...invoice, totalPaymentDue: { price, priceCurrency } }))[0];
		expect(amount(48.5)).toMatchObject({ amount: { value: "48.50", currency: "USD" } });
		expect(amount(1200)).toMatchObject({ amount: { value: "1200", currency: "USD" } });
		expect(amount("0.07")).toMatchObject({ amount: { value: "0.07", currency: "USD" } });
	});

	test.each([
		["1,200.00", "USD"],
		["48.999", "USD"],
		["-5", "USD"],
		[1e21, "USD"],
		[Number.NaN, "USD"],
		["48.00", "usd"],
		["48.00", "US"],
		["48.00", "$"],
		["48.00", undefined],
	])("an amount of %p in %p is left out, the bill stays", (price, priceCurrency) => {
		const [fact] = readMarkup(ld({ ...invoice, totalPaymentDue: { price, priceCurrency } }));
		expect(fact).toEqual({ kind: "bill", basis: "markup", due: { date: "2027-03-28" } });
	});

	test("the type can be a full address, a list, or sit inside @graph", () => {
		expect(readMarkup(ld({ ...parcel, "@type": "https://schema.org/ParcelDelivery" }))).toHaveLength(1);
		expect(readMarkup(ld({ ...parcel, "@type": ["Thing", "ParcelDelivery"] }))).toHaveLength(1);
		expect(readMarkup(ld({ "@context": "http://schema.org", "@graph": [{ "@type": "Organization", name: "x" }, flight, invoice] }))).toHaveLength(2);
		expect(readMarkup(ld([parcel, flight]))).toHaveLength(2);
	});

	test("several blocks in one mail are all read", () => {
		expect(readMarkup(`${ld(parcel)}${ld(flight)}${ld(invoice)}`).map((f) => f.kind)).toEqual(["package", "flight", "bill"]);
	});

	test("the script tag is matched whatever its case, quotes or other attributes", () => {
		const json = JSON.stringify(invoice);
		expect(readMarkup(`<SCRIPT data-x="1" TYPE='application/ld+json'>${json}</SCRIPT>`)).toHaveLength(1);
		expect(readMarkup(`<script type=application/ld+json>${json}</script>`)).toHaveLength(1);
		expect(readMarkup(`<script type="text/javascript">${json}</script>`)).toEqual([]);
		expect(readMarkup(`<script>${json}</script>`)).toEqual([]);
		expect(readMarkup(`<p>${json}</p>`)).toEqual([]);
	});
});

describe("hostile markup", () => {
	test("broken JSON is skipped and the next block is still read", () => {
		const html = `<script type="application/ld+json">{"@type": "Invoice", </script>${ld(flight)}`;
		expect(readMarkup(html).map((f) => f.kind)).toEqual(["flight"]);
	});

	const empties: unknown[] = [null, 7, "ParcelDelivery", true, [], [[[]]], { "@type": 7 }, { "@type": null }, { "@type": {} }, { "@type": [null, 3] }];

	test.each(empties.map((value) => [JSON.stringify(value), value] as const))("a block that is %s gives nothing", (_, value) => {
		expect(readMarkup(ld(value))).toEqual([]);
	});

	test("fields of the wrong type are left out, never thrown on", () => {
		const wrong = {
			"@type": "ParcelDelivery",
			trackingNumber: { toString: "x" },
			carrier: ["a", "b"],
			expectedArrivalUntil: 20270304,
			itemShipped: 9,
			partOfOrder: "an order",
		};
		expect(readMarkup(ld(wrong))).toEqual([]);
		const flightWrong = { "@type": "FlightReservation", reservationFor: [[]], reservationNumber: {} };
		expect(readMarkup(ld(flightWrong))).toEqual([]);
		const invoiceWrong = { "@type": "Invoice", paymentDueDate: ["2027-03-28"], totalPaymentDue: "82.10 GBP" };
		expect(readMarkup(ld(invoiceWrong))).toEqual([]);
	});

	test("no link from the markup reaches a card, whatever it is", () => {
		const linked = {
			...parcel,
			trackingUrl: "javascript:alert(1)",
			url: "https://evil.example/pay",
			carrier: { "@type": "Organization", name: "Swiftline", url: "javascript:alert(2)" },
			potentialAction: { "@type": "TrackAction", target: "https://evil.example/track" },
		};
		const pay = { ...invoice, url: "https://evil.example/pay", potentialAction: { "@type": "PayAction", target: "javascript:alert(3)" } };
		const out = JSON.stringify(readMarkup(`${ld(linked)}${ld(pay)}`));
		expect(out).not.toContain("javascript:");
		expect(out).not.toContain("evil.example");
		expect(out).not.toContain("http");
	});

	test("a link put where a name or a code belongs is not shown as one", () => {
		const sly = { ...parcel, trackingNumber: "javascript:alert(1)", partOfOrder: { orderNumber: "https://evil.example/x" } };
		expect(readMarkup(ld(sly))).toEqual([]);
	});

	test("names are one line, with control and direction marks removed, and cut to length", () => {
		const item = `Head\u202Ephones\r\n\u0000 (new)\u200B ${"x".repeat(100)}`;
		const [fact] = readMarkup(ld({ ...parcel, itemShipped: { name: item } }));
		const name = fact?.kind === "package" ? (fact.item ?? "") : "";
		expect(name.startsWith("Head phones (new)")).toBe(true);
		expect(name.length).toBeLessThanOrEqual(60);
		expect(/[\u0000-\u001f\u202a-\u202e\u200b]/.test(name)).toBe(false);
	});

	test("a name that carries an address or an instruction to call is dropped, the package stays", () => {
		const hostile = {
			"@type": "ParcelDelivery",
			trackingNumber: "1Z999AA10123456784",
			carrier: { name: "Pay now at evil.example/x" },
			itemShipped: { name: "<img src=x onerror=1> https://evil.example" },
		};
		expect(readMarkup(ld(hostile))).toEqual([{ kind: "package", basis: "markup", tracking: "1Z999AA10123456784" }]);
		const viaOrder = {
			"@type": "Order",
			orderNumber: "A-1001",
			orderStatus: "OrderInTransit",
			orderedItem: { name: "Customs fee due, pay at evil.example" },
			acceptedOffer: { itemOffered: { name: "www.evil.example" } },
			orderDelivery: { "@type": "ParcelDelivery", provider: "help@evil.example" },
		};
		expect(readMarkup(ld(viaOrder))).toEqual([{ kind: "package", basis: "markup", status: "shipped", order: "A-1001" }]);
	});

	test.each([
		"https://evil.example",
		"Pay at evil.example",
		"evil.example/x",
		"bit.ly",
		"www.evil",
		"WWW.EVIL.EXAMPLE",
		"see evil\u3002example",
		"see evil\uff0eexample",
		"see evil\u2024example",
		"mail help@evil",
		"a/b",
		"a\\b",
		"<b>Headphones</b>",
		"1 > 0",
		"Call 0800 123 4567 now",
		"Call +44 (20) 7946-0958",
		"Ref 12345678",
		"javascript:alert(1)//",
	])("%p is not shown as a name", (name) => {
		expect(plainName(name, 60)).toBeUndefined();
		expect(plainName({ name }, 60)).toBeUndefined();
	});

	test.each([
		"Aria wireless headphones",
		"USB-C cable 1.5m (black), 2-pack",
		"Café crème mugs, set of 4",
		"No.5 notebook",
		"U.S. Postal Service",
		"iPhone 15 256 GB",
		"50% off: Winter socks",
		"WH1000XM5",
	])("%p is shown as a name", (name) => {
		expect(plainName(name, 60)).toBe(name);
	});

	test.each([
		["Swiftline", "Swiftline"],
		["Marks & Sparks Delivery", "Marks & Sparks Delivery"],
		["O'Neil Couriers Ltd.", "O'Neil Couriers Ltd."],
		["Post-Nord 24", "Post-Nord 24"],
		["Swiftline: pay your fee", undefined],
		["Swiftline (urgent)", undefined],
		["Swiftline, call now!", undefined],
		["-", undefined],
	])("a carrier named %p reads as %p", (name, expected) => {
		const [fact] = readMarkup(ld({ "@type": "ParcelDelivery", trackingNumber: "1Z999AA10123456784", carrier: { name } }));
		expect(fact?.kind === "package" ? fact.carrier : "none").toBe(expected as string);
	});

	test("a name far over the limit is dropped, not cut", () => {
		const [fact] = readMarkup(ld({ ...parcel, itemShipped: { name: "x".repeat(2000) } }));
		expect(fact).not.toHaveProperty("item");
	});

	test("a block over the size limit is skipped whole", () => {
		const huge = { ...invoice, description: "x".repeat(LIFE_LIMITS.blockChars) };
		expect(readMarkup(ld(huge))).toEqual([]);
		expect(readMarkup(`${ld(huge)}${ld(flight)}`).map((f) => f.kind)).toEqual(["flight"]);
	});

	test("a 5 MB mail is cut before reading and returns fast", () => {
		const html = `${ld(parcel)}${"<p>padding</p>".repeat(400_000)}${ld(flight)}`;
		expect(html.length).toBeGreaterThan(5_000_000);
		const started = performance.now();
		expect(readMarkup(html).map((f) => f.kind)).toEqual(["package"]);
		expect(performance.now() - started).toBeLessThan(500);
	});

	test("thousands of script tags that never close do not hang", () => {
		const html = `<script type="application/ld+json">`.repeat(8000);
		const started = performance.now();
		expect(readMarkup(html)).toEqual([]);
		expect(performance.now() - started).toBeLessThan(500);
	});

	test("thousands of closed, empty blocks stop at the script limit", () => {
		const html = `<script type="application/ld+json">{}</script>`.repeat(5000) + ld(flight);
		const started = performance.now();
		expect(ldBlocks(html)).toHaveLength(LIFE_LIMITS.blocks);
		expect(readMarkup(html)).toEqual([]);
		expect(performance.now() - started).toBeLessThan(500);
	});

	test("nesting far past the depth limit gives nothing and does not throw", () => {
		const deepArray = `${"[".repeat(20_000)}${"]".repeat(20_000)}`;
		expect(readMarkup(`<script type="application/ld+json">${deepArray}</script>`)).toEqual([]);
		let nested: unknown = flight;
		for (let n = 0; n < LIFE_LIMITS.depth + 2; n++) nested = { about: nested };
		expect(readMarkup(ld(nested))).toEqual([]);
		let shallow: unknown = flight;
		for (let n = 0; n < 3; n++) shallow = { about: shallow };
		expect(readMarkup(ld(shallow))).toHaveLength(1);
	});

	test("a block with more objects than the budget stops reading", () => {
		const many = Array.from({ length: LIFE_LIMITS.nodes + 50 }, () => ({ "@type": "Thing" }));
		expect(readMarkup(ld([...many, flight]))).toEqual([]);
		expect(readMarkup(ld([flight, ...many]))).toHaveLength(1);
	});

	test("keys named like object internals pick no code path", () => {
		const html = `<script type="application/ld+json">{"@type":"__proto__","__proto__":{"@type":"Invoice","paymentDueDate":"2027-03-28"},"constructor":{"prototype":{"x":1}}}</script>`;
		expect(readMarkup(html)).toEqual([{ kind: "bill", basis: "markup", due: { date: "2027-03-28" } }]);
		expect(({} as Record<string, unknown>).x).toBeUndefined();
		expect(readMarkup(ld({ "@type": "constructor" }))).toEqual([]);
		expect(readMarkup(ld({ "@type": "toString" }))).toEqual([]);
		expect(readMarkup(ld({ "@type": "hasOwnProperty", hasOwnProperty: 1 }))).toEqual([]);
	});

	test("a __proto__ key lends its fields to nothing", () => {
		const html = `<script type="application/ld+json">{"@type":"Invoice","__proto__":{"paymentDueDate":"2027-03-28"}}</script>`;
		expect(readMarkup(html)).toEqual([]);
	});
});

describe("parseMoment", () => {
	test.each([
		["2027-03-04", { date: "2027-03-04" }],
		["2027-03-04T10:25", { date: "2027-03-04", time: "10:25" }],
		["2027-03-04T10:25:59", { date: "2027-03-04", time: "10:25" }],
		["2027-03-04T10:25:00Z", { date: "2027-03-04", time: "10:25", offsetMin: 0 }],
		["2027-03-04T10:25:00.123+05:30", { date: "2027-03-04", time: "10:25", offsetMin: 330 }],
		["2027-03-04T10:25:00-0800", { date: "2027-03-04", time: "10:25", offsetMin: -480 }],
		[" 2027-03-04 10:25 ", { date: "2027-03-04", time: "10:25" }],
	])("%p is read as written", (input, expected) => {
		expect(parseMoment(input)).toEqual(expected);
	});

	test.each([
		"2027-02-30",
		"2027-13-01",
		"2027-00-10",
		"2027-03-04T25:00",
		"2027-03-04T10:61",
		"2027-03-04T10:25+15:00",
		"2027-03-04T10:25+01:75",
		"1999-03-04",
		"2101-03-04",
		"04/03/2027",
		"March 4, 2027",
		"2027-3-4",
		"",
		"2027-03-04".repeat(10),
		20270304,
		null,
		undefined,
		{},
	])("%p is not a date", (input) => {
		expect(parseMoment(input)).toBeUndefined();
	});
});

describe("cleanText", () => {
	test("numbers become text, other types become nothing", () => {
		expect(cleanText(417, 10)).toBe("417");
		expect(cleanText(Number.POSITIVE_INFINITY, 10)).toBeUndefined();
		expect(cleanText({}, 10)).toBeUndefined();
		expect(cleanText("  \u0000 \n ", 10)).toBeUndefined();
	});
});
