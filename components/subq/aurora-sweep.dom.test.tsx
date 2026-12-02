import "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";

const React = await import("react");
const { render, screen, cleanup, fireEvent } = await import("@testing-library/react");
const { AuroraSweep } = await import("./aurora-sweep");

afterEach(cleanup);

type S = { status: "idle" | "streaming" | "done"; text: string };

function Harness({ state }: { state: S }) {
	return <AuroraSweep state={state as never} />;
}

describe("AuroraSweep", () => {
	test("waits for the first character, not the request", () => {
		const { rerender } = render(<Harness state={{ status: "idle", text: "" }} />);
		rerender(<Harness state={{ status: "streaming", text: "" }} />);
		expect(screen.queryByTestId("aurora-sweep")).toBeNull();
		rerender(<Harness state={{ status: "streaming", text: "\n " }} />);
		expect(screen.queryByTestId("aurora-sweep")).toBeNull();
		rerender(<Harness state={{ status: "streaming", text: "\n H" }} />);
		expect(screen.queryByTestId("aurora-sweep")).not.toBeNull();
	});

	test("sweeps once per run and leaves when the animation ends", () => {
		const { rerender } = render(<Harness state={{ status: "streaming", text: "" }} />);
		rerender(<Harness state={{ status: "streaming", text: "Hi" }} />);
		rerender(<Harness state={{ status: "streaming", text: "Hi there" }} />);
		const band = screen.getByTestId("aurora-sweep").querySelector(".aurora-sweep-band")!;
		fireEvent.animationEnd(band);
		expect(screen.queryByTestId("aurora-sweep")).toBeNull();
		rerender(<Harness state={{ status: "done", text: "Hi there" }} />);
		expect(screen.queryByTestId("aurora-sweep")).toBeNull();
		rerender(<Harness state={{ status: "streaming", text: "" }} />);
		rerender(<Harness state={{ status: "streaming", text: "Again" }} />);
		expect(screen.queryByTestId("aurora-sweep")).not.toBeNull();
	});

	test("a cached answer shows no sweep", () => {
		render(<Harness state={{ status: "done", text: "Cached" }} />);
		expect(screen.queryByTestId("aurora-sweep")).toBeNull();
	});
});
