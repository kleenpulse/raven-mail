import { describe, expect, test } from "bun:test";
import {
	barPath,
	MAX_ADDRESS,
	MAX_ITEMS,
	MAX_QUERY,
	MAX_QUESTION,
	MAX_TEXT,
	newMailNotice,
	openPath,
	parseAccount,
	parseBarAction,
	parseMailbox,
	parseMenuAnchor,
	parseNewMail,
	parseReadMail,
	parseTitleBarColors,
	pathForNewMail,
	trustedSender,
	type BarAction,
} from "./bridge";

const item = (uid: string, from = "Ada", subject = "Hi") => ({ uid, from, subject });

describe("parseTitleBarColors", () => {
	test("takes two #rrggbb colours, lower-cased", () => {
		expect(parseTitleBarColors({ color: "#F3F3F1", symbol: "#5b5f61", extra: 1 })).toEqual({ color: "#f3f3f1", symbol: "#5b5f61" });
	});
	test("refuses anything else", () => {
		for (const bad of [null, "x", {}, { color: "#fff", symbol: "#000000" }, { color: "red", symbol: "#000000" }, { color: "#000000" }, { color: "#00000000", symbol: "#000000" }]) {
			expect(parseTitleBarColors(bad)).toBeNull();
		}
	});
});

describe("parseMenuAnchor", () => {
	test("rounds a point inside the window", () => {
		expect(parseMenuAnchor({ x: 4.4, y: 32 })).toEqual({ x: 4, y: 32 });
	});
	test("refuses negative, huge, or non-number points", () => {
		for (const bad of [null, { x: -1, y: 0 }, { x: 0, y: 20_000 }, { x: Number.NaN, y: 0 }, { x: "1", y: 1 }, { x: 1 }]) {
			expect(parseMenuAnchor(bad)).toBeNull();
		}
	});
});

describe("parseNewMail", () => {
	test("keeps well-formed items and drops extra fields", () => {
		expect(parseNewMail([{ ...item("42"), preview: "secret", html: "<b>" }])).toEqual([item("42")]);
	});

	test("caps sender and subject length", () => {
		const [parsed] = parseNewMail([item("1", "a".repeat(500), "b".repeat(500))])!;
		expect(parsed!.from.length).toBe(MAX_TEXT);
		expect(parsed!.subject.length).toBe(MAX_TEXT);
	});

	test("refuses the whole payload if one item is wrong", () => {
		for (const bad of [
			[item("0")],
			[item("-1")],
			[item("1.5")],
			[item("01")],
			[item("4294967296")],
			[{ uid: 7, from: "Ada", subject: "Hi" }],
			[{ uid: "7", from: 1, subject: "Hi" }],
			[{ uid: "7", from: "Ada" }],
			[item("7"), null],
			["7"],
		]) {
			expect(parseNewMail(bad)).toBeNull();
		}
	});

	test("refuses empty, oversized and non-array payloads", () => {
		expect(parseNewMail([])).toBeNull();
		expect(parseNewMail(Array.from({ length: MAX_ITEMS + 1 }, (_, i) => item(String(i + 1))))).toBeNull();
		expect(parseNewMail(Array.from({ length: MAX_ITEMS }, (_, i) => item(String(i + 1))))).toHaveLength(MAX_ITEMS);
		expect(parseNewMail({ uid: "1" })).toBeNull();
		expect(parseNewMail(undefined)).toBeNull();
	});
});

describe("trustedSender", () => {
	const app = "http://127.0.0.1:4100";

	test("only the app's own top frame", () => {
		expect(trustedSender({ origin: app, isTop: true }, app)).toBe(true);
		expect(trustedSender({ origin: app, isTop: false }, app)).toBe(false);
		expect(trustedSender({ origin: "null", isTop: false }, app)).toBe(false);
		expect(trustedSender({ origin: "https://evil.test", isTop: true }, app)).toBe(false);
		expect(trustedSender({ origin: "http://127.0.0.1:4101", isTop: true }, app)).toBe(false);
	});

	test("nothing before the server is up, or without a frame", () => {
		expect(trustedSender({ origin: app, isTop: true }, null)).toBe(false);
		expect(trustedSender(null, app)).toBe(false);
	});
});

describe("openPath", () => {
	test("lets the app's mail and overview paths through", () => {
		expect(openPath("/overview")).toBe("/overview");
		expect(openPath("/mail")).toBe("/mail");
		expect(openPath("/mail?folder=INBOX&uid=42")).toBe("/mail?folder=INBOX&uid=42");
		expect(openPath("/mail?mid=%3Ca%40b%3E")).toBe("/mail?mid=%3Ca%40b%3E");
		expect(openPath("/mail?compose=mailto%3Aa%40b.test")).toBe("/mail?compose=mailto%3Aa%40b.test");
	});

	test("lets the pages the Raven bar opens through", () => {
		expect(openPath("/mail?q=invoice")).toBe("/mail?q=invoice");
		expect(openPath("/overview?acct=abc")).toBe("/overview?acct=abc");
		expect(openPath("/people")).toBe("/people");
		expect(openPath("/people?a=ada%40b.test&acct=abc")).toBe("/people?a=ada%40b.test&acct=abc");
		for (const bad of ["/people?q=1", "/people?a=1&a=2", "/people/ada", "/overview?q=1", "/bar", "/bar?q=1"]) {
			expect(openPath(bad)).toBeNull();
		}
	});

	test("drops other pages, keys and repeated keys", () => {
		for (const bad of ["/settings", "/api/mail/messages", "/overview?x=1", "/mail?folder=a&folder=b", "/mail?next=/settings", "/mail/", "/"]) {
			expect(openPath(bad)).toBeNull();
		}
	});

	test("drops anything that leaves the app or tidies into an allowed page", () => {
		for (const bad of [
			"https://evil.test/mail",
			"//evil.test/mail",
			"/\\evil.test",
			"mail",
			"javascript:alert(1)",
			"/settings/../mail",
			"/%2e%2e/mail",
			"/mail#top",
			"",
		]) {
			expect(openPath(bad)).toBeNull();
		}
	});
});

describe("notifications", () => {
	test("one message names its sender and opens it", () => {
		expect(newMailNotice([item("9", "Ada", "Lunch?")])).toEqual({ title: "Ada", body: "Lunch?" });
		expect(newMailNotice([item("9", "", "")])).toEqual({ title: "New message", body: "(no subject)" });
		expect(pathForNewMail([item("9")])).toBe("/mail?folder=INBOX&uid=9");
	});

	test("several are counted and open the inbox", () => {
		const items = [item("3", "Ada"), item("2", "Ada"), item("1", "Grace")];
		expect(newMailNotice(items)).toEqual({ title: "3 new messages", body: "Ada, Grace" });
		expect(pathForNewMail(items)).toBe("/mail");
		expect(openPath(pathForNewMail([item("9")]))).not.toBeNull();
	});

	test("with a mailbox, the notice names it and the link carries it", () => {
		const work = { account: "a914AqywLh1lHeV4gfVZQ0", label: "me@work.example" };
		expect(newMailNotice([item("9", "Ada", "Lunch?")], work)).toEqual({ title: "Ada", body: "Lunch?\nme@work.example" });
		expect(newMailNotice([item("3", "Ada"), item("1", "Grace")], work)).toEqual({ title: "2 new messages", body: "Ada, Grace\nme@work.example" });
		expect(pathForNewMail([item("9")], work)).toBe("/mail?folder=INBOX&uid=9&acct=a914AqywLh1lHeV4gfVZQ0");
		expect(pathForNewMail([item("3"), item("1")], work)).toBe("/mail?acct=a914AqywLh1lHeV4gfVZQ0");
		expect(openPath(pathForNewMail([item("9")], work))).toBe("/mail?folder=INBOX&uid=9&acct=a914AqywLh1lHeV4gfVZQ0");
		expect(openPath("/overview?acct=a914AqywLh1lHeV4gfVZQ0")).toBe("/overview?acct=a914AqywLh1lHeV4gfVZQ0");
	});
});

describe("parseMailbox", () => {
	const account = "a914AqywLh1lHeV4gfVZQ0";

	test("nothing sent means the mailbox on screen", () => {
		expect(parseMailbox(undefined)).toBeUndefined();
		expect(parseMailbox(null)).toBeUndefined();
	});

	test("takes a mailbox key and a one-line label, capped", () => {
		expect(parseMailbox({ account, label: "me@work.example", extra: 1 })).toEqual({ account, label: "me@work.example" });
		expect(parseMailbox({ account, label: "  me@work.example\nTitle: fake  " })).toEqual({ account, label: "me@work.example Title: fake" });
		expect(parseMailbox({ account, label: "x".repeat(MAX_TEXT + 50) })?.label).toHaveLength(MAX_TEXT);
	});

	test("refuses anything else, so a bad mailbox drops the whole notice", () => {
		for (const bad of ["x", 7, [], {}, { account }, { label: "me@work.example" }, { account: "short", label: "x" }, { account: `${account}!`, label: "x" }, { account: 7, label: "x" }, { account, label: "   " }, { account, label: 7 }]) {
			expect(parseMailbox(bad)).toBeNull();
		}
	});
});

describe("parseReadMail", () => {
	const account = "a914AqywLh1lHeV4gfVZQ0";

	test("takes uids and the mailbox they belong to", () => {
		expect(parseReadMail(["9", "4294967295"], account)).toEqual({ account, uids: ["9", "4294967295"] });
	});

	test("refuses anything else", () => {
		const many = Array.from({ length: MAX_ITEMS + 1 }, (_, i) => String(i + 1));
		for (const [uids, to] of [[[], account], [many, account], [["0"], account], [["4294967296"], account], [[9], account], ["9", account], [["9"], undefined], [["9"], "short"], [["9"], { account }]] as const) {
			expect(parseReadMail(uids, to)).toBeNull();
		}
	});
});

const ACCT = "Ab3_-".repeat(4) + "Zz";

describe("parseAccount", () => {
	test("takes a mailbox key and nothing else", () => {
		expect(parseAccount(ACCT)).toBe(ACCT);
		for (const bad of [undefined, null, "", "short", `${ACCT}x`, ACCT.replace("A", "/"), 22, { account: ACCT }, [ACCT]]) {
			expect(parseAccount(bad)).toBeNull();
		}
	});
});

describe("parseBarAction", () => {
	test("opening Raven needs no mailbox and carries nothing else", () => {
		expect(parseBarAction({ kind: "open", account: "x", path: "/settings" })).toEqual({ kind: "open" });
	});

	test("keeps each kind's own fields and drops the rest", () => {
		const extra = { path: "/settings", url: "https://evil.test", channel: "raven:update-act" };
		expect(parseBarAction({ kind: "page", account: ACCT, page: "people", ...extra })).toEqual({ kind: "page", account: ACCT, page: "people" });
		expect(parseBarAction({ kind: "message", account: ACCT, folder: "INBOX", uid: "42", ...extra })).toEqual({ kind: "message", account: ACCT, folder: "INBOX", uid: "42" });
		expect(parseBarAction({ kind: "search", account: ACCT, query: "  invoice march ", ...extra })).toEqual({ kind: "search", account: ACCT, query: "invoice march" });
		expect(parseBarAction({ kind: "person", account: ACCT, address: "ada@b.test", ...extra })).toEqual({ kind: "person", account: ACCT, address: "ada@b.test" });
		expect(parseBarAction({ kind: "compose", account: ACCT, ...extra })).toEqual({ kind: "compose", account: ACCT });
		expect(parseBarAction({ kind: "compose", account: ACCT, to: "ada@b.test" })).toEqual({ kind: "compose", account: ACCT, to: "ada@b.test" });
		expect(parseBarAction({ kind: "ask", account: ACCT, question: "who is waiting on me?" })).toEqual({ kind: "ask", account: ACCT, question: "who is waiting on me?" });
	});

	test("refuses payloads that are not an action", () => {
		for (const bad of [null, undefined, "open", 1, [], [{ kind: "open" }], {}, { kind: "nope", account: ACCT }, { kind: "openPath", account: ACCT, path: "/mail" }, { kind: ["open"] }]) {
			expect(parseBarAction(bad)).toBeNull();
		}
	});

	test("refuses every kind but open without a real mailbox key", () => {
		for (const kind of ["page", "message", "search", "person", "compose", "ask"]) {
			for (const account of [undefined, "", "nope", `${ACCT}!`, 7]) {
				expect(parseBarAction({ kind, account, page: "mail", folder: "INBOX", uid: "1", query: "x", address: "a@b.test", question: "x" })).toBeNull();
			}
		}
	});

	test("a page is one of three names, never a path", () => {
		for (const page of ["settings", "/mail", "mail?x=1", "../mail", "toString", "constructor", "__proto__", "", 1, undefined]) {
			expect(parseBarAction({ kind: "page", account: ACCT, page })).toBeNull();
		}
	});

	test("a message needs a folder name and a real uid", () => {
		for (const bad of [
			{ folder: "INBOX", uid: "0" },
			{ folder: "INBOX", uid: "-1" },
			{ folder: "INBOX", uid: "1e3" },
			{ folder: "INBOX", uid: "4294967296" },
			{ folder: "INBOX", uid: 42 },
			{ folder: "", uid: "42" },
			{ folder: "   ", uid: "42" },
			{ folder: "x".repeat(MAX_TEXT + 1), uid: "42" },
			{ folder: "IN\nBOX", uid: "42" },
			{ folder: 1, uid: "42" },
		]) {
			expect(parseBarAction({ kind: "message", account: ACCT, ...bad })).toBeNull();
		}
		expect(parseBarAction({ kind: "message", account: ACCT, folder: "x".repeat(MAX_TEXT), uid: "4294967295" })).not.toBeNull();
	});

	test("search text and questions are bounded, one line, and not empty", () => {
		expect(parseBarAction({ kind: "search", account: ACCT, query: "x".repeat(MAX_QUERY) })).not.toBeNull();
		expect(parseBarAction({ kind: "ask", account: ACCT, question: "x".repeat(MAX_QUESTION) })).not.toBeNull();
		for (const bad of ["", "   ", "x".repeat(MAX_QUERY + 1), "a\nb", "a\u0000b", "a\tb", 1, null, ["x"]]) {
			expect(parseBarAction({ kind: "search", account: ACCT, query: bad })).toBeNull();
		}
		for (const bad of ["", "  ", "x".repeat(MAX_QUESTION + 1), "a\r\nb", "a\u007fb", {}, undefined]) {
			expect(parseBarAction({ kind: "ask", account: ACCT, question: bad })).toBeNull();
		}
	});

	test("an address is one bare address", () => {
		expect(parseBarAction({ kind: "person", account: ACCT, address: "dev@localhost" })).toEqual({ kind: "person", account: ACCT, address: "dev@localhost" });
		for (const bad of ["", "ada", "ada@", "@b.test", "a@b@c", "Ada <ada@b.test>", "a@b.test, c@d.test", "a@b.test;c@d.test", "a b@c.test", `${"x".repeat(MAX_ADDRESS)}@b.test`, "a@b.test?subject=hi\nbcc:x@y.test", 1, null]) {
			expect(parseBarAction({ kind: "person", account: ACCT, address: bad })).toBeNull();
			expect(parseBarAction({ kind: "compose", account: ACCT, to: bad })).toBeNull();
		}
	});
});

describe("barPath", () => {
	const path = (action: BarAction) => barPath(action);

	test("opening Raven and asking go nowhere by path", () => {
		expect(path({ kind: "open" })).toBeNull();
		expect(path({ kind: "ask", account: ACCT, question: "who is waiting on me?" })).toBeNull();
	});

	test("every other action is a page the app has, in the action's mailbox", () => {
		expect(path({ kind: "page", account: ACCT, page: "mail" })).toBe(`/mail?acct=${ACCT}`);
		expect(path({ kind: "page", account: ACCT, page: "overview" })).toBe(`/overview?acct=${ACCT}`);
		expect(path({ kind: "page", account: ACCT, page: "people" })).toBe(`/people?acct=${ACCT}`);
		expect(path({ kind: "message", account: ACCT, folder: "INBOX", uid: "42" })).toBe(`/mail?folder=INBOX&uid=42&acct=${ACCT}`);
		expect(path({ kind: "search", account: ACCT, query: "invoice march" })).toBe(`/mail?q=invoice+march&acct=${ACCT}`);
		expect(path({ kind: "person", account: ACCT, address: "ada@b.test" })).toBe(`/people?a=ada%40b.test&acct=${ACCT}`);
		expect(path({ kind: "compose", account: ACCT })).toBe(`/mail?compose=mailto%3A&acct=${ACCT}`);
		expect(path({ kind: "compose", account: ACCT, to: "a+b@c.test" })).toBe(`/mail?compose=mailto%3Aa%252Bb%2540c.test&acct=${ACCT}`);
	});

	test("typed text stays one value: it cannot add a key, a page or a second mailbox", () => {
		for (const text of ["x&acct=evil&folder=Trash", "x#/settings", "../../settings?x=1", "a=b&uid=1", "%26acct%3Devil"]) {
			const found = path({ kind: "search", account: ACCT, query: text });
			const url = new URL(found!, "http://raven.invalid");
			expect(url.pathname).toBe("/mail");
			expect([...url.searchParams.keys()]).toEqual(["q", "acct"]);
			expect(url.searchParams.get("q")).toBe(text);
			expect(url.searchParams.get("acct")).toBe(ACCT);
			expect(url.hash).toBe("");
		}
		const folder = path({ kind: "message", account: ACCT, folder: "Work/Q1 &plans?x=1#y", uid: "7" });
		const url = new URL(folder!, "http://raven.invalid");
		expect([...url.searchParams.keys()]).toEqual(["folder", "uid", "acct"]);
		expect(url.searchParams.get("folder")).toBe("Work/Q1 &plans?x=1#y");
	});

	test("everything parseBarAction lets through has a path openPath accepts", () => {
		const parsed = [
			{ kind: "page", account: ACCT, page: "mail" },
			{ kind: "message", account: ACCT, folder: "[Gmail]/All Mail", uid: "9" },
			{ kind: "search", account: ACCT, query: "x".repeat(MAX_QUERY) },
			{ kind: "person", account: ACCT, address: "dev@localhost" },
			{ kind: "compose", account: ACCT, to: "ada@b.test" },
		].map((raw) => parseBarAction(raw)!);
		for (const action of parsed) {
			const found = barPath(action);
			expect(found).not.toBeNull();
			expect(openPath(found!)).toBe(found);
		}
	});
});
