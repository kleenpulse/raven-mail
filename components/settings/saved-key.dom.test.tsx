import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";
import type { JevStatus, KeyStatus } from "@/lib/jev/client";

const React = await import("react");
const { render, screen, cleanup } = await import("@testing-library/react");
const { SavedKey, keyHealth, jevStatusLine, subqStatusLine } = await import("./sections");

afterEach(cleanup);

describe("SavedKey", () => {
	test("masks the key, shows its last four and says it works", () => {
		const { container } = render(<SavedKey company="SubQ" hint="3f9a" health="working" />);
		expect(container.textContent).toContain("••••••••••••3f9a");
		expect(screen.getByText("Saved SubQ key ending in 3f9a. SubQ accepts it.")).toBeTruthy();
		expect(screen.getByText("Working")).toBeTruthy();
	});

	test("a refused key says so", () => {
		render(<SavedKey company="TypeSafe" hint="zz99" health="refused" />);
		expect(screen.getByText("Refused")).toBeTruthy();
		expect(screen.getByText("Saved TypeSafe key ending in zz99. TypeSafe is refusing it.")).toBeTruthy();
	});

	test("a check that never reached the provider is not a refusal", () => {
		render(<SavedKey company="SubQ" hint="rIPF" health="unchecked" />);
		expect(screen.queryByText("Refused")).toBeNull();
		expect(screen.getByText("Not checked")).toBeTruthy();
		expect(screen.getByText("Saved SubQ key ending in rIPF. Raven couldn't reach SubQ to check it.")).toBeTruthy();
	});
});

const user = (live: boolean, rejected = false): KeyStatus => ({ source: "user", hint: "rIPF", live, ...(rejected ? { rejected: true as const } : {}) });
const off: KeyStatus = { source: null, hint: null, live: false };
const status = (jev: KeyStatus, subq: KeyStatus): JevStatus => ({ ...jev, kage: true, subq, savant: subq.source === "user" && subq.live });

describe("key health", () => {
	test("only a provider's refusal reads as refused", () => {
		expect(keyHealth(user(true))).toBe("working");
		expect(keyHealth(user(false, true))).toBe("refused");
		expect(keyHealth(user(false))).toBe("unchecked");
	});

	test("SubQ: refused and unreachable read differently", () => {
		expect(subqStatusLine(status(off, user(false, true)))).toBe("SubQ isn't accepting your key ending in rIPF, so SubQ is skipped. Check the key at console.subq.ai, or replace it.");
		expect(subqStatusLine(status(off, user(false)))).toBe("Raven couldn't reach SubQ to check your key ending in rIPF just now. It still uses the key, and checks again in a minute.");
	});

	test("Jev: refused and unreachable read differently", () => {
		expect(jevStatusLine(status(user(false, true), off))).toBe("TypeSafe isn't accepting your key ending in rIPF, so Ask and Deep triage run on Kage, Raven's built-in engine.");
		expect(jevStatusLine(status(user(false), off))).toBe("Raven couldn't reach TypeSafe to check your key ending in rIPF just now. It still uses the key, and checks again in a minute.");
	});
});
