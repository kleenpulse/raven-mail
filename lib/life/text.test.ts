import { describe, expect, test } from "bun:test";
import { packageStatus, plainFromHtml, readText } from "./text";

describe("packages from the words of a mail", () => {
	test("a shipped subject with a labelled tracking number and order is a package", () => {
		expect(readText("Your order has shipped", "Order #9931 is on its way. Tracking: 1Z999AA10123456784.")).toEqual([
			{ kind: "package", basis: "text", status: "shipped", tracking: "1Z999AA10123456784", order: "9931" },
		]);
	});

	test.each([
		["Your order has shipped", "shipped"],
		["Dispatched: your parcel", "shipped"],
		["Your headphones are on the way", "shipped"],
		["Your parcel is on its way", "shipped"],
		["Out for delivery today", "out"],
		["Your package was delivered", "delivered"],
		["Delivered: order 5521", "delivered"],
	])("%p reads as %s", (subject, status) => {
		expect(packageStatus(subject)).toBe(status as ReturnType<typeof packageStatus>);
	});

	test.each([
		"Your package could not be delivered",
		"Delivery attempt failed",
		"Undelivered parcel: action required",
		"We missed you: your parcel was not delivered",
		"Your shipment is on hold, confirm your address",
		"Problem with your delivery",
		"Your shipped order is delayed",
		"Verify your details to get your parcel delivered",
		"Weekly roundup",
		"Shipping update",
	])("%p gives no status, so no card", (subject) => {
		expect(packageStatus(subject)).toBeUndefined();
		expect(readText(subject, "Tracking number: 1Z999AA10123456784")).toEqual([]);
	});

	test("the subject alone is not enough", () => {
		expect(readText("Your order has shipped", "It will be with you soon.")).toEqual([]);
		expect(readText("Your order has shipped", "Tracking is available in your account.")).toEqual([]);
		expect(readText("Your order has shipped", "Tracking: https://track.example/1Z999AA10123456784")).toEqual([]);
	});

	test.each([
		["Tracking number: SL4482019375GB", "SL4482019375GB"],
		["tracking no. # sl4482019375gb", "SL4482019375GB"],
		["Your tracking code is 00340434161094042557.", "00340434161094042557"],
		["Tracking ID: 9400111899223197428490", "9400111899223197428490"],
	])("%p gives the tracking number", (body, tracking) => {
		expect(readText("Your order has shipped", body)[0]).toMatchObject({ tracking });
	});

	test.each([
		["Order number: 112-3456789-1234567", "112-3456789-1234567"],
		["Order #A1B2C3 has left", "A1B2C3"],
		["Your order id is SH-48213.", "SH-48213"],
	])("%p gives the order number", (body, order) => {
		expect(readText("Your order has shipped", body)[0]).toMatchObject({ order });
	});

	test("an order word with no digits is not an order number", () => {
		expect(readText("Your order has shipped", "Your order is confirmed and packed.")).toEqual([]);
	});

	test("two different tracking numbers in one mail give none", () => {
		const body = "Tracking: 1Z999AA10123456784. Order #9931. Tracking: 1Z999AA10999999999.";
		expect(readText("Your order has shipped", body)).toEqual([{ kind: "package", basis: "text", status: "shipped", order: "9931" }]);
	});

	test("the same number twice is still one number", () => {
		const body = "Tracking: 1Z999AA10123456784. Again, tracking: 1Z999AA10123456784.";
		expect(readText("Your order has shipped", body)[0]).toMatchObject({ tracking: "1Z999AA10123456784" });
	});
});

describe("bills from the words of a mail", () => {
	const bill = (body: string, subject = "Your electricity bill is ready") => readText(subject, body);

	test("a labelled due day and amount make a bill", () => {
		expect(bill("Amount due: £82.10\nDue date: 28 December 2026")).toEqual([
			{ kind: "bill", basis: "text", due: { date: "2026-12-28" }, amount: { value: "82.10", currency: "£" } },
		]);
	});

	test.each([
		["Due date: 2027-01-05", "2027-01-05"],
		["Payment due: 5 January 2027", "2027-01-05"],
		["Payment due date: 5th Jan 2027", "2027-01-05"],
		["Please pay by January 5, 2027.", "2027-01-05"],
		["Due on Jan. 5th, 2027", "2027-01-05"],
		["This invoice is due Sept 9 2027", "2027-09-09"],
		["Payable by 1 May 2027", "2027-05-01"],
	])("%p is due on %s", (body, date) => {
		expect(bill(body)[0]).toMatchObject({ due: { date } });
	});

	test.each([
		"Due date: 05/01/2027",
		"Due date: 1/5/27",
		"Due 5 January",
		"Due next Friday",
		"Due date: 30 February 2027",
		"Your bill is overdue 5 January 2027",
		"Issued 5 January 2027",
		"",
	])("%p gives no due day, so no card", (body) => {
		expect(bill(body)).toEqual([]);
	});

	test("two different due days in one mail give no card", () => {
		expect(bill("Due date: 5 January 2027. If you pay late it is due by 12 January 2027.")).toEqual([]);
	});

	test.each([
		["Amount due: $48.00", { value: "48.00", currency: "$" }],
		["Amount due: $48.00.", { value: "48.00", currency: "$" }],
		["Total due $1,234.56", { value: "1234.56", currency: "$" }],
		["Balance due is €48", { value: "48", currency: "€" }],
		["Amount due: 48.00 USD", { value: "48.00", currency: "USD" }],
		["Total amount due: EUR 1,200.00", { value: "1200.00", currency: "EUR" }],
		["Amount payable of £7.05 by then", { value: "7.05", currency: "£" }],
	])("%p gives the amount as written", (line, amount) => {
		expect(bill(`${line}\nDue date: 2027-01-05`)[0]).toMatchObject({ amount });
	});

	test.each([
		"Amount due: 48.00 now",
		"Amount due: 48.00",
		"Amount due: $48.5",
		"Amount due: $48.005",
		"Amount due: 48,00 €",
		"Amount: $48.00",
		"You paid $48.00",
		"Amount due of the 500 units",
	])("%p gives no amount, the bill stays", (line) => {
		expect(bill(`${line}\nDue date: 2027-01-05`)).toEqual([{ kind: "bill", basis: "text", due: { date: "2027-01-05" } }]);
	});

	test("two different amounts in one mail give no amount", () => {
		const body = "Amount due: $48.00. Total due: $52.00. Due date: 2027-01-05";
		expect(bill(body)).toEqual([{ kind: "bill", basis: "text", due: { date: "2027-01-05" } }]);
	});

	test.each([
		"Invoice #1842, payment received",
		"Receipt for your invoice",
		"Thank you for your payment on your bill",
		"Your bill was paid",
		"Refund for invoice 77",
		"Lunch Thursday?",
		"Renewal notice",
	])("%p is not a bill to pay", (subject) => {
		expect(bill("Amount due: $48.00\nDue date: 2027-01-05", subject)).toEqual([]);
	});

	test("one mail can hold a package and a bill", () => {
		const facts = readText("Invoice for the order that shipped", "Order #9931. Due date: 2027-01-05");
		expect(facts.map((f) => f.kind)).toEqual(["package", "bill"]);
	});

	test("flights are never read from words", () => {
		expect(readText("Your flight NW 417 to New York", "Flight NW417 departs LHR 10:25 on 4 March 2027. Confirmation K7RQ2M.")).toEqual([]);
	});
});

describe("hostile text", () => {
	test("long runs of spaces do not slow the reader", () => {
		const body = `tracking${" ".repeat(200_000)}order${"\n".repeat(200_000)}due`;
		const started = performance.now();
		expect(readText("Your order has shipped", body)).toEqual([]);
		expect(performance.now() - started).toBeLessThan(500);
	});

	test("thousands of half labels do not slow the reader", () => {
		const body = "tracking number amount due due date order ".repeat(20_000);
		const started = performance.now();
		expect(readText("Your bill has shipped", body)).toEqual([]);
		expect(performance.now() - started).toBeLessThan(500);
	});

	test("only the start of a long mail is read", () => {
		const body = `${"word ".repeat(10_000)}Tracking: 1Z999AA10123456784`;
		expect(readText("Your order has shipped", body)).toEqual([]);
	});
});

describe("plainFromHtml", () => {
	test("tags go, words and common entities stay", () => {
		const html = "<p>Amount&nbsp;due: &pound;82.10</p><div>Due&#32;date: <b>28 December 2026</b> &amp; no later</div>";
		expect(plainFromHtml(html).replace(/\s+/g, " ").trim()).toBe("Amount due: £82.10 Due date: 28 December 2026 & no later");
	});

	test("script, style, head and comments are dropped with what is inside them", () => {
		const html =
			"<head><title>Tracking: AAAA1111BBBB</title></head><style>.x{content:'Tracking: CCCC2222DDDD'}</style><!-- Tracking: EEEE3333FFFF --><script>var t='Tracking: GGGG4444HHHH'</script><p>Hello</p>";
		expect(plainFromHtml(html).trim()).toBe("Hello");
	});

	test("a header tag is not mistaken for head", () => {
		expect(plainFromHtml("<header>Top</header><p>Body</p>").replace(/\s+/g, " ").trim()).toBe("Top Body");
	});

	test("a bill written only in HTML is read", () => {
		const html = "<table><tr><td>Amount due:</td><td>&#36;48.00</td></tr><tr><td>Due date:</td><td>5 January 2027</td></tr></table>";
		expect(readText("Your invoice", plainFromHtml(html))).toEqual([
			{ kind: "bill", basis: "text", due: { date: "2027-01-05" }, amount: { value: "48.00", currency: "$" } },
		]);
	});

	test("numbers that are not characters become a space, never an error", () => {
		expect(plainFromHtml("a&#9999999;b&#x110000;c&#0;d&#xD800;e&#55296;f")).toBe("a b c d e f");
		expect(plainFromHtml("&notathing; &#12abc;")).toBe("&notathing; &#12abc;");
	});

	test.each([
		["comments that never close", "<!-- x ".repeat(40_000)],
		["scripts that never close", "<script>".repeat(40_000)],
		["tags that never close", "<p ".repeat(100_000)],
		["a wall of open brackets", "<".repeat(300_000)],
		["styles opened again and again", "<style>a</style>".repeat(20_000)],
	])("%s do not hang", (_, html) => {
		const started = performance.now();
		expect(typeof plainFromHtml(html)).toBe("string");
		expect(performance.now() - started).toBeLessThan(500);
	});

	test("the output is cut to the limit", () => {
		expect(plainFromHtml("word ".repeat(100_000)).length).toBeLessThanOrEqual(40_000);
		expect(plainFromHtml("word ".repeat(100), 20)).toHaveLength(20);
	});
});
