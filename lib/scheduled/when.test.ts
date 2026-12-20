import { afterEach, describe, expect, test } from "bun:test";
import {
	CLAIM_STALE_MS,
	LATE_SEND_MS,
	MAX_AHEAD_MS,
	RETRY_MS,
	claimIsStale,
	dueNow,
	lateBy,
	lateLabel,
	needsRun,
	problemText,
	sendNowFailure,
	sendAtFor,
	sendAtLabel,
	sendAtLabelWithZone,
	sendAtPresets,
	signOutNote,
	stateOf,
	zoneLabel,
} from "./when";

const now = new Date("2026-12-18T10:00:00Z");
const plus = (ms: number) => new Date(now.getTime() + ms);
const MINUTE = 60_000;

afterEach(() => {
	process.env.TZ = "UTC";
});

describe("sendAtFor", () => {
	test("takes a time ahead of now, up to a year", () => {
		expect(sendAtFor(plus(1).toISOString(), now)).toEqual(plus(1));
		expect(sendAtFor(plus(MAX_AHEAD_MS).toISOString(), now)).toEqual(plus(MAX_AHEAD_MS));
	});

	test.each([
		["now", plus(0).toISOString()],
		["the past", plus(-1).toISOString()],
		["over a year out", plus(MAX_AHEAD_MS + 1).toISOString()],
		["not a date", "soon"],
		["an empty string", ""],
	])("refuses %s", (_label, at) => {
		expect(sendAtFor(at, now)).toBeNull();
	});
});

describe("stateOf", () => {
	test("waiting until an hour past its time, then late", () => {
		expect(stateOf({ status: "waiting", dueAt: plus(MINUTE) }, now)).toBe("waiting");
		expect(stateOf({ status: "waiting", dueAt: plus(-LATE_SEND_MS) }, now)).toBe("waiting");
		expect(stateOf({ status: "waiting", dueAt: plus(-LATE_SEND_MS - 1) }, now)).toBe("late");
	});

	test("held stays held, and a claimed or just-sent row reads as sending", () => {
		expect(stateOf({ status: "held", dueAt: plus(-10 * LATE_SEND_MS) }, now)).toBe("held");
		expect(stateOf({ status: "sending", dueAt: plus(-10 * LATE_SEND_MS) }, now)).toBe("sending");
		expect(stateOf({ status: "sent", dueAt: plus(MINUTE) }, now)).toBe("sending");
	});
});

describe("dueNow", () => {
	const row = (over: Partial<Parameters<typeof dueNow>[0]> = {}) => ({ status: "waiting" as const, dueAt: now, problem: null, updatedAt: plus(-MINUTE), ...over });

	test("from its time until an hour after, and never before", () => {
		expect(dueNow(row(), now)).toBe(true);
		expect(dueNow(row({ dueAt: plus(1) }), now)).toBe(false);
		expect(dueNow(row({ dueAt: plus(-LATE_SEND_MS) }), now)).toBe(true);
		expect(dueNow(row({ dueAt: plus(-LATE_SEND_MS - 1) }), now)).toBe(false);
	});

	test.each(["sending", "sent", "held"] as const)("never for a %s row", (status) => {
		expect(dueNow(row({ status }), now)).toBe(false);
	});

	test("after the server could not be reached, it waits two minutes between tries", () => {
		expect(dueNow(row({ problem: "offline", updatedAt: plus(-RETRY_MS + 1) }), now)).toBe(false);
		expect(dueNow(row({ problem: "offline", updatedAt: plus(-RETRY_MS) }), now)).toBe(true);
	});

	test("a clock that moved back does not block the next try for ever", () => {
		expect(dueNow(row({ problem: "offline", updatedAt: plus(RETRY_MS) }), now)).toBe(true);
	});
});

describe("claimIsStale", () => {
	test("after five minutes, in either direction of the clock, or with no claim time", () => {
		expect(claimIsStale(plus(-CLAIM_STALE_MS + 1), now)).toBe(false);
		expect(claimIsStale(plus(-CLAIM_STALE_MS), now)).toBe(true);
		expect(claimIsStale(plus(CLAIM_STALE_MS), now)).toBe(true);
		expect(claimIsStale(null, now)).toBe(true);
	});
});

describe("needsRun", () => {
	const item = (state: Parameters<typeof needsRun>[0][number]["state"], dueAt: Date) => ({ state, dueAt: dueAt.toISOString() });

	test("only for mail whose time has come, or one that is mid-send", () => {
		expect(needsRun([], now)).toBe(false);
		expect(needsRun([item("waiting", plus(1))], now)).toBe(false);
		expect(needsRun([item("waiting", now)], now)).toBe(true);
		expect(needsRun([item("sending", plus(MINUTE))], now)).toBe(true);
	});

	test("late, held and unreadable mail waits for the user, not for the timer", () => {
		expect(needsRun([item("late", plus(-MINUTE)), item("held", plus(-MINUTE)), item("unreadable", plus(-MINUTE))], now)).toBe(false);
	});
});

describe("sendAtPresets", () => {
	test("a Friday morning: one hour, this afternoon, tomorrow at 9, Monday at 9", () => {
		expect(sendAtPresets(now).map((p) => [p.id, p.at.toISOString()])).toEqual([
			["hour", "2026-12-18T11:00:00.000Z"],
			["afternoon", "2026-12-18T14:00:00.000Z"],
			["tomorrow", "2026-12-19T09:00:00.000Z"],
			["monday", "2026-12-21T09:00:00.000Z"],
		]);
	});

	test("after noon there is no afternoon, and on a Sunday tomorrow is Monday, shown once", () => {
		const sunday = new Date("2026-12-20T15:30:00Z");
		expect(sendAtPresets(sunday).map((p) => [p.id, p.at.toISOString()])).toEqual([
			["hour", "2026-12-20T16:30:00.000Z"],
			["tomorrow", "2026-12-21T09:00:00.000Z"],
		]);
	});

	test("every preset is ahead of now", () => {
		for (const hour of [0, 8, 11, 12, 20, 23]) {
			const at = new Date(Date.UTC(2026, 11, 18, hour, 59, 59));
			for (const preset of sendAtPresets(at)) expect(preset.at.getTime()).toBeGreaterThan(at.getTime());
		}
	});

	test("tomorrow at 9 stays 9 on the wall clock across a daylight-saving change", () => {
		process.env.TZ = "America/New_York";
		const before = new Date("2027-03-13T15:00:00Z");
		const tomorrow = sendAtPresets(before).find((p) => p.id === "tomorrow")!;
		expect(tomorrow.at.toISOString()).toBe("2027-03-14T13:00:00.000Z");
		expect(tomorrow.at.getHours()).toBe(9);
		const hour = sendAtPresets(before).find((p) => p.id === "hour")!;
		expect(hour.at.getTime() - before.getTime()).toBe(3_600_000);
	});
});

describe("labels", () => {
	test("today, tomorrow, this year, another year", () => {
		expect(sendAtLabel("2026-12-18T15:00:00Z", now)).toBe("today at 15:00");
		expect(sendAtLabel("2026-12-19T09:00:00Z", now)).toBe("tomorrow at 09:00");
		expect(sendAtLabel("2026-12-21T09:00:00Z", now)).toBe("Mon 21 Dec at 09:00");
		expect(sendAtLabel("2027-01-04T09:00:00Z", now)).toBe("4 Jan 2027 at 09:00");
	});

	test("the zone is named, and follows the computer's zone", () => {
		expect(sendAtLabelWithZone("2026-12-19T09:00:00Z", now)).toBe(`tomorrow at 09:00 (${zoneLabel(new Date("2026-12-19T09:00:00Z"))})`);
		expect(zoneLabel(now)).toMatch(/UTC|GMT/);
		process.env.TZ = "Africa/Lagos";
		expect(sendAtLabelWithZone("2026-12-19T09:00:00Z", now)).toBe("tomorrow at 10:00 (GMT+1)");
	});

	test("how late, in whole minutes", () => {
		expect(lateLabel(0)).toBe("");
		expect(lateLabel(29_000)).toBe("");
		expect(lateLabel(MINUTE)).toBe("1 minute late");
		expect(lateLabel(20 * MINUTE)).toBe("20 minutes late");
		expect(lateBy(plus(-5 * MINUTE), now)).toBe(5 * MINUTE);
		expect(lateBy(plus(5 * MINUTE), now)).toBe(0);
	});

	test("every state that needs the user says whether the mail went", () => {
		expect(problemText({ state: "waiting", problem: null })).toBe("");
		expect(problemText({ state: "waiting", problem: "offline" })).toBe("Raven can't reach the mail server. It will try again.");
		expect(problemText({ state: "sending", problem: null })).toBe("Sending now.");
		expect(problemText({ state: "late", problem: null })).toBe("Not sent. Raven was not running at that time.");
		expect(problemText({ state: "late", problem: "offline" })).toBe("Not sent. Raven could not reach the mail server at that time.");
		expect(problemText({ state: "held", problem: "sign-in" })).toMatch(/^Not sent\. .*password/);
		expect(problemText({ state: "held", problem: "refused" })).toMatch(/^Not sent\. .*refused/);
		expect(problemText({ state: "held", problem: "unsure" })).toBe("This may have been sent. Check Sent before you send it again.");
		expect(problemText({ state: "unreadable", problem: null })).toMatch(/can't read .* not sent/);
	});

	test("a failed Send now promises another try only for a mail that will get one", () => {
		expect(sendNowFailure("waiting", "offline")).toBe("Raven can't reach the mail server. It will try again.");
		for (const state of ["late", "held"] as const) {
			expect(sendNowFailure(state, "offline")).toBe("Raven can't reach the mail server. Try again when you are online.");
		}
		expect(sendNowFailure("late", "sign-in")).toMatch(/password/);
		expect(sendNowFailure("waiting", "unsure")).toMatch(/may have been sent/);
	});

	test("the sign-out note counts the mail left behind", () => {
		expect(signOutNote(0)).toBe("");
		expect(signOutNote(1)).toMatch(/^1 scheduled message stays .* It will not be sent until you sign in/);
		expect(signOutNote(3)).toMatch(/^3 scheduled messages stay .* They will not be sent until you sign in/);
	});
});
