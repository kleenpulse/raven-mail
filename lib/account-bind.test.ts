import { afterEach, describe, expect, test } from "bun:test";
import {
	accountStorageKey,
	bindAccount,
	boundAccount,
	forgetAccountStorage,
	onAccountBind,
	subscribeBound,
	unbindAccount,
} from "@/lib/account-bind";

afterEach(() => unbindAccount());

function memoryStorage(entries: Record<string, string>) {
	const map = new Map(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		key: (i: number) => [...map.keys()][i] ?? null,
		removeItem: (name: string) => void map.delete(name),
		names: () => [...map.keys()],
	};
}

describe("bindAccount", () => {
	test("tells each binder the new mailbox and the one it replaces", () => {
		const seen: [string, string | null][] = [];
		onAccountBind((next, prev) => seen.push([next, prev]));
		bindAccount("a");
		bindAccount("b");
		expect(seen).toEqual([
			["a", null],
			["b", "a"],
		]);
		expect(boundAccount()).toBe("b");
	});

	test("binding the same mailbox again does nothing", () => {
		let calls = 0;
		onAccountBind(() => calls++);
		bindAccount("a");
		bindAccount("a");
		expect(calls).toBe(1);
	});

	test("a binder added late is told the mailbox already bound", () => {
		bindAccount("a");
		const seen: [string, string | null][] = [];
		onAccountBind((next, prev) => seen.push([next, prev]));
		expect(seen).toEqual([["a", null]]);
	});

	test("watchers hear a bind after the binders ran, and an unbind", () => {
		const order: string[] = [];
		onAccountBind((next) => order.push(`bind:${next}`));
		const stop = subscribeBound(() => order.push(`watch:${boundAccount()}`));
		bindAccount("a");
		unbindAccount();
		stop();
		bindAccount("b");
		expect(order).toEqual(["bind:a", "watch:a", "watch:null", "bind:b"]);
	});
});

describe("forgetAccountStorage", () => {
	const filled = () =>
		memoryStorage({
			"em-compose": "old",
			[accountStorageKey("em-compose", "a")]: "1",
			[accountStorageKey("em-compose", "b")]: "2",
			"em-compose-local:a": "3",
			other: "4",
		});

	test("one mailbox: only its own entry goes", () => {
		const storage = filled();
		forgetAccountStorage(storage, "em-compose", "a");
		expect(storage.names()).toEqual(["em-compose", "em-compose:b", "em-compose-local:a", "other"]);
	});

	test("no mailbox named: every mailbox's entry and the old shared one go", () => {
		const storage = filled();
		forgetAccountStorage(storage, "em-compose");
		expect(storage.names()).toEqual(["em-compose-local:a", "other"]);
	});
});
