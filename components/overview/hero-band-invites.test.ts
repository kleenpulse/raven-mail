import { describe, expect, test } from "bun:test";
import { invitesTip } from "./hero-band";

describe("invitesTip", () => {
	test("names the count, says what a click does, and caps at the five the overview keeps", () => {
		expect(invitesTip(0)).toBe("No recent meeting invites. Click to ask about this week");
		expect(invitesTip(1)).toBe("1 recent meeting invite. Click to see them");
		expect(invitesTip(3)).toBe("3 recent meeting invites. Click to see them");
		expect(invitesTip(5)).toBe("5+ recent meeting invites. Click to see them");
	});
});
