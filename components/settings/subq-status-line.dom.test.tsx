import "@/test/dom";
import { describe, expect, test } from "bun:test";
import type { JevStatus, KeyStatus } from "@/lib/jev/client";

const { subqStatusLine } = await import("./sections");

const off: KeyStatus = { source: null, hint: null, live: false };
const key = (source: "user" | "server", live = true): KeyStatus => ({ source, hint: source === "user" ? "ab12" : null, live });
const status = (jev: KeyStatus, subq: KeyStatus): JevStatus => ({ ...jev, kage: true, subq, savant: subq.source === "user" && subq.live });

describe("subqStatusLine", () => {
	test("the user's SubQ key outranks this Raven's Jev key", () => {
		const line = subqStatusLine(status(key("server"), key("user")));
		expect(line).not.toContain("Jev still answers Ask first");
		expect(line).toContain("SubQ answers Ask, even before this Raven's Jev key.");
	});

	test("with both keys the user's, Jev answers first", () => {
		expect(subqStatusLine(status(key("user"), key("user")))).toContain("Jev still answers Ask first");
	});

	test("a rejected Jev key of the user's leaves SubQ answering", () => {
		const line = subqStatusLine(status(key("user", false), key("user")));
		expect(line).toContain("SubQ answers Ask.");
		expect(line).not.toContain("even before");
	});

	test("no Jev key at all", () => {
		expect(subqStatusLine(status(off, key("user")))).toContain("SubQ answers Ask.");
	});
});
