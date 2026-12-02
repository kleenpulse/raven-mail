import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";

const React = await import("react");
const { render, screen, cleanup, fireEvent } = await import("@testing-library/react");
const { SummaryCard } = await import("./thread-summary");

afterEach(cleanup);

const noop = () => {};
const summary = (status: "idle" | "done" | "streaming" | "error", text = "") =>
	({ status, text, error: "SubQ stopped before it finished. Try again.", run: async () => {}, stop: noop, reset: noop }) as unknown as Parameters<typeof SummaryCard>[0]["summary"];

function Card({ s }: { s: ReturnType<typeof summary> }) {
	return <SummaryCard summary={s} folder="INBOX" uid="1" />;
}

const toggle = () => screen.getByRole("button", { name: /(Collapse|Expand) summary/ });

describe("SummaryCard", () => {
	test("a summary from an earlier visit comes back folded to its first line", () => {
		render(<Card s={summary("done", "A CI run passed on main.\n\nTo do:\n- Nothing")} />);
		expect(toggle().getAttribute("aria-expanded")).toBe("false");
		expect(toggle().textContent).toContain("A CI run passed on main.");
		expect(document.getElementById(toggle().getAttribute("aria-controls")!)!.hasAttribute("inert")).toBe(true);
		fireEvent.click(toggle());
		expect(toggle().getAttribute("aria-expanded")).toBe("true");
	});

	test("a summary written while you watch stays open until you fold it", () => {
		const { rerender } = render(<Card s={summary("streaming", "Half")} />);
		rerender(<Card s={summary("done", "Half a summary.")} />);
		expect(toggle().getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(toggle());
		rerender(<Card s={summary("done", "Half a summary.")} />);
		expect(toggle().getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(toggle());
		expect(toggle().getAttribute("aria-expanded")).toBe("true");
	});

	test("closed and summarized again, it comes back open", () => {
		const { rerender } = render(<Card s={summary("streaming", "First")} />);
		fireEvent.click(toggle());
		rerender(<Card s={summary("idle")} />);
		rerender(<Card s={summary("streaming", "Second")} />);
		expect(toggle().getAttribute("aria-expanded")).toBe("true");
	});

	test("an error while folded stays folded, but the folded line shows it", () => {
		const { rerender } = render(<Card s={summary("streaming", "Half a sum")} />);
		fireEvent.click(toggle());
		rerender(<Card s={summary("error", "Half a sum")} />);
		expect(toggle().getAttribute("aria-expanded")).toBe("false");
		expect(screen.getByRole("alert").textContent).toContain("stopped before it finished");
		expect(screen.getByRole("alert").closest("button")).toBeNull();
		fireEvent.click(toggle());
		expect(toggle().getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(toggle());
		expect(toggle().getAttribute("aria-expanded")).toBe("false");
	});
});
