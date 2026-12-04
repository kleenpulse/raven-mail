import { afterEach, describe, expect, test } from "bun:test";
import { getPick, requestSwitch, setPick, setSwitcher, subscribePick } from "@/lib/account-pick";

afterEach(() => {
	setPick(null);
	setSwitcher(null);
});

describe("the tab's pick", () => {
	test("listeners hear a change, and not a repeat", () => {
		let calls = 0;
		const stop = subscribePick(() => calls++);
		setPick("a");
		setPick("a");
		setPick("b");
		stop();
		setPick("c");
		expect(calls).toBe(2);
		expect(getPick()).toBe("c");
	});

	test("a switch asked for from outside React reaches the provider's switcher", () => {
		const asked: string[] = [];
		requestSwitch("early");
		setSwitcher((account) => asked.push(account));
		requestSwitch("a");
		expect(asked).toEqual(["a"]);
	});
});
