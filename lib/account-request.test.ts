import { describe, expect, test } from "bun:test";
import { ACCOUNT_HEADER, withAccount } from "@/lib/account-request";

describe("withAccount", () => {
	test("adds the mailbox to the headers it is given, keeping them", () => {
		expect(withAccount("k", { accept: "application/json" })).toEqual({ accept: "application/json", [ACCOUNT_HEADER]: "k" });
	});

	test("alone, it is just the mailbox", () => {
		expect(withAccount("k")).toEqual({ [ACCOUNT_HEADER]: "k" });
	});

	test("the mailbox wins over a header of the same name", () => {
		expect(withAccount("mine", { [ACCOUNT_HEADER]: "other" })[ACCOUNT_HEADER]).toBe("mine");
	});
});
