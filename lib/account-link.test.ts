import { describe, expect, test } from "bun:test";
import { splitAccountLink } from "./account-link";

describe("splitAccountLink", () => {
	test("a link with no mailbox is left as it is", () => {
		expect(splitAccountLink("/mail?folder=INBOX&uid=7")).toEqual({ account: null, path: "/mail?folder=INBOX&uid=7" });
		expect(splitAccountLink("/overview")).toEqual({ account: null, path: "/overview" });
	});

	test("the mailbox is taken out and the rest of the link is kept", () => {
		expect(splitAccountLink("/mail?folder=INBOX&uid=7&acct=k-work")).toEqual({ account: "k-work", path: "/mail?folder=INBOX&uid=7" });
		expect(splitAccountLink("/mail?acct=k-work&uid=7")).toEqual({ account: "k-work", path: "/mail?uid=7" });
	});

	test("a link that only names a mailbox has no query left", () => {
		expect(splitAccountLink("/mail?acct=k-work")).toEqual({ account: "k-work", path: "/mail" });
	});

	test("an empty mailbox name is still reported, so the caller can refuse it", () => {
		expect(splitAccountLink("/mail?acct=")).toEqual({ account: "", path: "/mail" });
	});

	test("a link that leaves the app is not read", () => {
		expect(splitAccountLink("//evil.test/mail?acct=k-work")).toEqual({ account: null, path: "//evil.test/mail?acct=k-work" });
	});
});
