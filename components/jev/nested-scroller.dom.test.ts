import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";
import { isNestedScroller } from "./nested-scroller";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("isNestedScroller", () => {
	test("the page scroller counts, a card's own scroller inside it doesn't", () => {
		document.body.innerHTML = `<main><div id="page" style="overflow-y:auto"><section style="overflow-y:auto"><div id="note" style="overflow-y:auto"></div></section></div></main>`;
		expect(isNestedScroller(document.getElementById("page")!)).toBe(false);
		expect(isNestedScroller(document.getElementById("note")!)).toBe(true);
	});

	test("side-by-side panes are both page scrollers", () => {
		document.body.innerHTML = `<main style="overflow:hidden"><div><div id="list" style="overflow-y:auto"></div><div id="reader" style="overflow-y:scroll"></div></div></main>`;
		expect(isNestedScroller(document.getElementById("list")!)).toBe(false);
		expect(isNestedScroller(document.getElementById("reader")!)).toBe(false);
	});
});

describe("an overflow-x wrapper", () => {
	test("hiding only sideways overflow doesn't make a wrapper a scroller", () => {
		document.body.innerHTML = `<main><div id="wrap" style="overflow-x:hidden;overflow-y:auto"><div id="page" style="overflow-y:auto"></div></div></main>`;
		const wrap = document.getElementById("wrap")!;
		Object.defineProperty(wrap, "scrollHeight", { value: 500, configurable: true });
		Object.defineProperty(wrap, "clientHeight", { value: 500, configurable: true });
		expect(isNestedScroller(document.getElementById("page")!)).toBe(false);
		Object.defineProperty(wrap, "scrollHeight", { value: 900, configurable: true });
		expect(isNestedScroller(document.getElementById("page")!)).toBe(true);
	});
});
