import { describe, expect, test } from "bun:test";
import { ruleActionFrom } from "@/lib/rules/types";

describe("ruleActionFrom", () => {
	test("takes an action a link may ask for", () => {
		expect(ruleActionFrom("trash")).toBe("trash");
		expect(ruleActionFrom("star")).toBe("star");
		expect(ruleActionFrom("read")).toBe("read");
		expect(ruleActionFrom("archive")).toBe("archive");
	});

	test("falls back to archive for move, which needs a folder, and for anything else", () => {
		expect(ruleActionFrom("move")).toBe("archive");
		expect(ruleActionFrom("delete")).toBe("archive");
		expect(ruleActionFrom("")).toBe("archive");
		expect(ruleActionFrom(null)).toBe("archive");
	});
});
