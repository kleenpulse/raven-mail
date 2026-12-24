import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { sendOnce } from "@/lib/mail/send-once";

const MINUTE = 60_000;
const start = new Date("2026-12-24T10:00:00Z");
const later = (ms: number) => setSystemTime(new Date(start.getTime() + ms));

afterEach(() => void setSystemTime());

describe("sendOnce", () => {
	test("the same id asked again while the first still runs joins it", async () => {
		const id = crypto.randomUUID();
		const gate = Promise.withResolvers<string>();
		let runs = 0;
		const run = () => {
			runs += 1;
			return gate.promise;
		};
		const both = [sendOnce("me", id, run), sendOnce("me", id, run)];
		gate.resolve("went");
		expect(await Promise.all(both)).toEqual(["went", "went"]);
		expect(await sendOnce("me", id, run)).toBe("went");
		expect(runs).toBe(1);
	});

	test("another mailbox and another id are their own sends", async () => {
		const id = crypto.randomUUID();
		expect(await sendOnce("me", id, async () => "mine")).toBe("mine");
		expect(await sendOnce("you", id, async () => "yours")).toBe("yours");
		expect(await sendOnce("me", crypto.randomUUID(), async () => "next")).toBe("next");
	});

	test("an answer is kept for ten minutes", async () => {
		later(0);
		const id = crypto.randomUUID();
		await sendOnce("me", id, async () => "first");
		later(10 * MINUTE - 1);
		expect(await sendOnce("me", id, async () => "second")).toBe("first");
		later(10 * MINUTE);
		expect(await sendOnce("me", id, async () => "second")).toBe("second");
	});

	test("a send that takes an hour is never started a second time", async () => {
		later(0);
		const id = crypto.randomUUID();
		const gate = Promise.withResolvers<string>();
		const first = sendOnce("me", id, () => gate.promise);
		later(60 * MINUTE);
		const again = sendOnce("me", id, async () => "twice");
		gate.resolve("once");
		expect([await first, await again]).toEqual(["once", "once"]);
	});

	test("a failure is an answer too", async () => {
		const id = crypto.randomUUID();
		await expect(sendOnce("me", id, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
		await expect(sendOnce("me", id, async () => "yes")).rejects.toThrow("no");
	});
});
