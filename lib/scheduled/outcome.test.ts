import { describe, expect, test } from "bun:test";
import { connectFailure, failureOf } from "./outcome";

const err = (code?: string, responseCode?: number) => Object.assign(new Error("x"), { code, responseCode });

describe("failureOf: what a failed send means for the mail", () => {
	test.each([
		["EAUTH", 535, "sign-in"],
		["ENOAUTH", undefined, "sign-in"],
		["EOAUTH2", undefined, "sign-in"],
		["EENVELOPE", 550, "refused"],
		["EENVELOPE", undefined, "refused"],
		["EMESSAGE", 552, "refused"],
		["EMESSAGE", undefined, "refused"],
		["EENVELOPE", 451, "retry"],
		["EMESSAGE", 421, "retry"],
		["EDNS", undefined, "retry"],
	] as const)("%s %s: not sent, %s", (code, responseCode, expected) => {
		expect(failureOf(err(code, responseCode))).toBe(expected);
	});

	test.each([
		["ETIMEDOUT", undefined],
		["ESOCKET", undefined],
		["ECONNECTION", undefined],
		["ETLS", undefined],
		["EPROTOCOL", 250],
		[undefined, undefined],
	] as const)("%s %s could be before or after the server took it: unsure", (code, responseCode) => {
		expect(failureOf(err(code, responseCode))).toBe("unsure");
	});

	test("things that are not errors are unsure too", () => {
		for (const thrown of [null, undefined, "boom", 42, {}, { code: 7, responseCode: "550" }]) expect(failureOf(thrown)).toBe("unsure");
	});
});

describe("connectFailure: before any mail is handed over", () => {
	test("a rejected password is a sign-in problem, anything else is offline", () => {
		expect(connectFailure(err("EAUTH", 535))).toBe("sign-in");
		expect(connectFailure(err("ENOAUTH"))).toBe("sign-in");
		for (const code of ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", undefined]) expect(connectFailure(err(code))).toBe("offline");
		expect(connectFailure(null)).toBe("offline");
	});
});
