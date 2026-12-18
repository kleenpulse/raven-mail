import { describe, expect, test } from "bun:test";
import { ADDRESS_MAX, cleanAddress, PERSON_PARAM, personLink, searchLink } from "@/lib/people/link";

describe("cleanAddress", () => {
	test("trims and lower-cases a real address", () => {
		expect(cleanAddress("  Maya@Northwind.Example ")).toBe("maya@northwind.example");
	});

	test.each([null, undefined, "", "   ", "maya", "maya@", "@northwind.example", "a b@c.example", "Maya <maya@northwind.example>", 'x"y@c.example', "a@b.exam\nple"])(
		"%p is not an address",
		(raw) => {
			expect(cleanAddress(raw)).toBeNull();
		},
	);

	test.each(["a@b@c.example", "a,b@c.example", "a@b.example;c@d.example"])("%p is more than one address", (raw) => {
		expect(cleanAddress(raw)).toBeNull();
	});

	test("a host with no dot is still an address, as mail from a local server has one", () => {
		expect(cleanAddress("Root@Localhost")).toBe("root@localhost");
	});

	test("an address longer than the limit is refused", () => {
		expect(cleanAddress(`${"a".repeat(ADDRESS_MAX)}@b.example`)).toBeNull();
	});

	test("markup never passes", () => {
		expect(cleanAddress("<script>alert(1)</script>@x.example")).toBeNull();
		expect(cleanAddress("a@b.example<img src=x>")).toBeNull();
	});
});

describe("links", () => {
	test("a person link carries the address encoded once, lower-cased", () => {
		const link = personLink("Maya+News@Northwind.example");
		expect(link).toBe("/people?a=maya%2Bnews%40northwind.example");
		expect(new URL(link, "http://x").searchParams.get(PERSON_PARAM)).toBe("maya+news@northwind.example");
	});

	test("an odd address cannot add its own query fields", () => {
		const url = new URL(personLink("a&b=c#d@x.example"), "http://x");
		expect([...url.searchParams.keys()]).toEqual([PERSON_PARAM]);
		expect(url.hash).toBe("");
	});

	test("a search link puts the address in the mail search", () => {
		const url = new URL(searchLink("maya+news@northwind.example"), "http://x");
		expect(url.pathname).toBe("/mail");
		expect(url.searchParams.get("q")).toBe("maya+news@northwind.example");
	});
});
