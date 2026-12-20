import { describe, expect, test } from "bun:test";
import {
	PULL_MAX,
	PULL_TRIGGER,
	nearScreenEdge,
	pullDistance,
	swipeAxis,
	swipeKind,
	swipeSide,
	swipeThreshold,
} from "@/lib/mail/swipe";

describe("swipeAxis", () => {
	test("waits until the finger has moved", () => {
		expect(swipeAxis(6, 3)).toBeNull();
		expect(swipeAxis(-9, 9)).toBeNull();
	});

	test("a clearly sideways move is a swipe", () => {
		expect(swipeAxis(24, 4)).toBe("x");
		expect(swipeAxis(-30, 10)).toBe("x");
	});

	test("a downward or diagonal move is a scroll", () => {
		expect(swipeAxis(3, 14)).toBe("y");
		expect(swipeAxis(12, 12)).toBe("y");
		expect(swipeAxis(14, 10)).toBe("y");
	});
});

describe("swipeSide", () => {
	test("the threshold follows the row width within limits", () => {
		expect(swipeThreshold(200)).toBe(72);
		expect(swipeThreshold(336)).toBeCloseTo(100.8);
		expect(swipeThreshold(900)).toBe(120);
	});

	test("a short drag does nothing", () => {
		expect(swipeSide(60, 336)).toBeNull();
		expect(swipeSide(-100, 336)).toBeNull();
	});

	test("a long drag picks its side", () => {
		expect(swipeSide(101, 336)).toBe("right");
		expect(swipeSide(-140, 336)).toBe("left");
	});
});

describe("nearScreenEdge", () => {
	test("leaves the edges to the system back gesture", () => {
		expect(nearScreenEdge(10, 360)).toBe(true);
		expect(nearScreenEdge(350, 360)).toBe(true);
		expect(nearScreenEdge(24, 360)).toBe(false);
		expect(nearScreenEdge(180, 360)).toBe(false);
	});
});

describe("swipeKind", () => {
	const can = { archive: true, trash: true };

	test("archive and trash need the folder to allow them", () => {
		expect(swipeKind("archive", { unread: false }, can)).toBe("archive");
		expect(swipeKind("archive", { unread: false }, { archive: false, trash: true })).toBeNull();
		expect(swipeKind("trash", { unread: false }, can)).toBe("trash");
		expect(swipeKind("trash", { unread: false }, { archive: true, trash: false })).toBeNull();
	});

	test("read flips what the row is now", () => {
		expect(swipeKind("read", { unread: true }, can)).toBe("read");
		expect(swipeKind("read", { unread: false }, can)).toBe("unread");
	});

	test("none turns the side off", () => {
		expect(swipeKind("none", { unread: true }, can)).toBeNull();
	});
});

describe("pullDistance", () => {
	test("resists, never goes negative and stops at the cap", () => {
		expect(pullDistance(-20)).toBe(0);
		expect(pullDistance(100)).toBe(45);
		expect(pullDistance(1000)).toBe(PULL_MAX);
	});

	test("the trigger can be reached", () => {
		expect(pullDistance(130)).toBeGreaterThanOrEqual(PULL_TRIGGER);
	});
});
