import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";

const React = await import("react");
const { render, screen, cleanup } = await import("@testing-library/react");
const { SavedKey } = await import("./sections");

afterEach(cleanup);

describe("SavedKey", () => {
	test("masks the key, shows its last four and says it works", () => {
		const { container } = render(<SavedKey company="SubQ" hint="3f9a" live />);
		expect(container.textContent).toContain("••••••••••••3f9a");
		expect(container.textContent).not.toContain("Refused");
		expect(screen.getByText("Saved SubQ key ending in 3f9a. SubQ accepts it.")).toBeTruthy();
		expect(screen.getByText("Working")).toBeTruthy();
	});

	test("a refused key says so", () => {
		render(<SavedKey company="TypeSafe" hint="zz99" live={false} />);
		expect(screen.getByText("Refused")).toBeTruthy();
		expect(screen.getByText("Saved TypeSafe key ending in zz99. TypeSafe is refusing it.")).toBeTruthy();
	});
});
