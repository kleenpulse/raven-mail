import { describe, expect, test } from "bun:test";
import { joinSignedIn, sameAddress } from "@/lib/auth/join-session";
import { makeSession } from "@/test/helpers/session";

describe("joinSignedIn", () => {
	test("a first mailbox is left as it is", () => {
		const session = makeSession();
		expect(joinSignedIn(session, [], null)).toEqual(session);
	});

	test("a new mailbox gets the keys of the one on screen", () => {
		const active = makeSession({ jevKey: "jev-active", subqKey: "subq-active" });
		const other = makeSession({ jevKey: "jev-other" });
		const joined = joinSignedIn(makeSession(), [other, active], active);
		expect(joined.jevKey).toBe("jev-active");
		expect(joined.subqKey).toBe("subq-active");
	});

	test("a key the mailbox on screen lacks comes from another signed-in mailbox", () => {
		const active = makeSession({ jevKey: "jev-active" });
		const other = makeSession({ subqKey: "subq-other" });
		const joined = joinSignedIn(makeSession(), [active, other], active);
		expect(joined.jevKey).toBe("jev-active");
		expect(joined.subqKey).toBe("subq-other");
	});

	test("with no keys anywhere, none are added", () => {
		const joined = joinSignedIn(makeSession(), [makeSession()], null);
		expect("jevKey" in joined).toBe(false);
		expect("subqKey" in joined).toBe(false);
	});

	test("signing in again to a mailbox keeps its own keys and its place in the list", () => {
		const before = makeSession({ createdAt: 1_000, jevKey: "jev-mine" });
		const active = makeSession({ createdAt: 2_000, jevKey: "jev-active" });
		const again = makeSession({ email: before.email, createdAt: 9_000, password: "new" });
		const joined = joinSignedIn(again, [before, active], active);
		expect(joined.jevKey).toBe("jev-mine");
		expect(joined.createdAt).toBe(1_000);
		expect(joined.password).toBe("new");
	});
});

describe("sameAddress", () => {
	test("ignores case and outer spaces", () => {
		expect(sameAddress({ email: " Me@Work.example " }, { email: "me@work.example" })).toBe(true);
		expect(sameAddress({ email: "me@work.example" }, { email: "me@home.example" })).toBe(false);
	});
});
