import { describe, expect, test } from "bun:test";
import { actionDone, actionPhrase, actionVerb, parseCommand, readAsk, splitAge } from "@/lib/jev/ask/command";
import { looksLikeQuestion } from "@/lib/jev/ask/question";

describe("parseCommand", () => {
	test.each([
		["archive every promotion older than two weeks", "archive", "every promotion older than two weeks"],
		["Archive all newsletters.", "archive", "all newsletters"],
		["trash receipts from Stripe", "trash", "receipts from Stripe"],
		["delete the roadmap thread", "trash", "the roadmap thread"],
		["get rid of all promos", "trash", "all promos"],
		["star anything about the roadmap", "star", "anything about the roadmap"],
		["flag everything from Maya", "star", "everything from Maya"],
		["mark all unread as read", "read", "all unread"],
		["mark everything from Maya as read", "read", "everything from Maya"],
		["mark all read", "read", "all"],
		["mark as read", "read", ""],
		["mark as read all newsletters", "read", "all newsletters"],
		["please archive all newsletters", "archive", "all newsletters"],
		["can you archive all newsletters?", "archive", "all newsletters"],
		["ok, trash these promotions!", "trash", "these promotions"],
	] as const)("%s", (question, kind, rest) => {
		expect(parseCommand(question)).toEqual({ kind, rest });
	});

	test.each([
		"star wars tickets?",
		"star wars tickets",
		"archive of last year's invoices",
		"read the latest from Ada",
		"trash talk from Sam",
		"archive all newsletters?",
		"what did I archive last week",
		"archive",
		"starred emails from Maya",
		"archived receipts",
		"mark all as unread",
		"mark unread",
		"could you star wars tickets?",
		"who's waiting on my reply?",
		"delete roadmap",
	])("is not a command: %s", (question) => {
		expect(parseCommand(question)).toBeNull();
	});
});

describe("splitAge", () => {
	test.each([
		["promotions older than two weeks", "promotions", 14],
		["receipts older than 10 days", "receipts", 10],
		["newsletters older than a week", "newsletters", 7],
		["mail from more than a month ago", "mail", 30],
		["promos that are older than 3 days old", "promos", 3],
		["updates over 2 weeks old", "updates", 14],
		["older than one day", "", 1],
	] as const)("%s", (text, rest, days) => {
		expect(splitAge(text)).toEqual({ text: rest, olderThanDays: days });
	});

	test.each(["more than 3 weeks of receipts", "over 20 invoices", "older than Maya", "older than 0 days", "older than two weekends"])(
		"leaves the text alone: %s",
		(text) => {
			expect(splitAge(text)).toEqual({ text });
		},
	);
});

describe("readAsk", () => {
	test("a plain question is passed through whole", () => {
		expect(readAsk("  Who's waiting on my reply?  ")).toEqual({ kind: null, text: "Who's waiting on my reply?" });
	});

	test("a plain question keeps its age", () => {
		expect(readAsk("receipts older than a week")).toEqual({ kind: null, text: "receipts", olderThanDays: 7 });
	});

	test("a command loses its verb, its age and its leading quantifiers", () => {
		expect(readAsk("archive every promotion older than two weeks")).toEqual({ kind: "archive", text: "promotion", olderThanDays: 14 });
		expect(readAsk("trash everything from Maya")).toEqual({ kind: "trash", text: "from Maya" });
		expect(readAsk("star anything about the roadmap")).toEqual({ kind: "star", text: "about the roadmap" });
		expect(readAsk("mark all unread as read")).toEqual({ kind: "read", text: "unread" });
	});

	test("a command with nothing after the quantifier has no text", () => {
		expect(readAsk("mark all as read")).toEqual({ kind: "read", text: "" });
		expect(readAsk("archive everything older than a month")).toEqual({ kind: "archive", text: "", olderThanDays: 30 });
		expect(readAsk("archive all of these")).toEqual({ kind: "archive", text: "" });
	});
});

describe("commands that leave mail out", () => {
	test.each([
		["archive everything except receipts", "archive"],
		["star everything except from Maya", "star"],
		["delete all but the receipts", "trash"],
		["trash all newsletters not from Stripe", "trash"],
		["archive everything that is not from Maya", "archive"],
		["archive everything that isn't from Maya", "archive"],
		["archive everything that isn’t from Maya", "archive"],
		["mark everything except receipts as read", "read"],
		["archive all mail other than invoices", "archive"],
		["archive all newsletters apart from the weekly digest", "archive"],
		["trash all promos excluding Stripe", "trash"],
		["archive all non-urgent mail", "archive"],
		["archive all mail with no attachments", "archive"],
		["archive all mail without attachments", "archive"],
		["archive everything, but keep mail from Maya", "archive"],
		["archive everything not older than two weeks", "archive"],
	] as const)("%s is read as a command with no mail named", (question, kind) => {
		expect(readAsk(question)).toEqual({ kind, text: "", excludes: true });
	});

	test("the opposite of read is not read as mark as read", () => {
		expect(parseCommand("mark everything from Maya as not read")).toBeNull();
		expect(parseCommand("mark everything as not read")).toBeNull();
		expect(parseCommand("mark as not read")).toBeNull();
		expect(parseCommand("mark everything from Maya as unread")).toBeNull();
		expect(readAsk("mark everything from Maya as not read").kind).toBeNull();
	});

	test("a hyphen or an address is not a 'no'", () => {
		expect(readAsk("trash everything from no-reply@shop.example")).toEqual({ kind: "trash", text: "from no-reply@shop.example" });
		expect(readAsk("archive all notifications")).toEqual({ kind: "archive", text: "notifications" });
		expect(readAsk("archive all mail from Nora")).toEqual({ kind: "archive", text: "mail from Nora" });
	});
});

describe("things that are not mail", () => {
	test.each([
		"delete my account",
		"delete the draft",
		"delete this rule",
		"archive this folder",
		"delete this message",
		"archive this",
		"trash that email",
		"flag this as spam",
		"flag everything from Maya as important",
		"mark this as read",
	])("%s is not a mail command", (question) => {
		expect(parseCommand(question)).toBeNull();
	});

	test("the same words inside a longer ask still name mail", () => {
		expect(parseCommand("archive all account alerts")).toEqual({ kind: "archive", rest: "all account alerts" });
		expect(parseCommand("trash all mail about the new rules")).toEqual({ kind: "trash", rest: "all mail about the new rules" });
	});
});

describe("action wording", () => {
	test("asks, reports and names each action", () => {
		expect(actionPhrase("archive", "12 emails")).toBe("Archive 12 emails");
		expect(actionPhrase("trash", "12 emails")).toBe("Move 12 emails to Trash");
		expect(actionPhrase("read", "1 email")).toBe("Mark 1 email as read");
		expect(actionPhrase("star", "3")).toBe("Star 3");
		expect(actionDone("archive", "12 emails")).toBe("Archived 12 emails");
		expect(actionDone("trash", "12 emails")).toBe("Moved 12 emails to Trash");
		expect(actionDone("read", "1 email")).toBe("Marked 1 email as read");
		expect(actionDone("star", "3 emails")).toBe("Starred 3 emails");
		expect(actionVerb("trash")).toBe("move to Trash");
		expect(actionVerb("read")).toBe("mark as read");
	});
});

describe("looksLikeQuestion", () => {
	test("a command goes to Ask, a verb-led search does not", () => {
		expect(looksLikeQuestion("archive all newsletters")).toBe(true);
		expect(looksLikeQuestion("mark all as read")).toBe(true);
		expect(looksLikeQuestion("archive")).toBe(false);
	});
});
