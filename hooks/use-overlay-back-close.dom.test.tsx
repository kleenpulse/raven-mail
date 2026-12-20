import "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

const React = await import("react");
const { render, cleanup, act } = await import("@testing-library/react");
const { useOverlayBackClose } = await import("./use-overlay-back-close");

const realMatchMedia = window.matchMedia;
const realPush = window.history.pushState;
const realBack = window.history.back;

let pushes = 0;

function onPhone(phone: boolean) {
	window.matchMedia = ((query: string) => ({ matches: phone, media: query })) as typeof window.matchMedia;
}

function pressBack() {
	act(() => {
		window.dispatchEvent(new Event("popstate"));
	});
}

function Overlay({ open, close }: { open: boolean; close: () => void }) {
	useOverlayBackClose(open, close);
	return null;
}

function Closable({ onClose }: { onClose: () => void }) {
	const [open, setOpen] = React.useState(true);
	return (
		<Overlay
			open={open}
			close={() => {
				onClose();
				setOpen(false);
			}}
		/>
	);
}

beforeEach(() => {
	pushes = 0;
	window.history.pushState = () => {
		pushes++;
	};
	window.history.back = () => {};
	onPhone(true);
});

afterEach(async () => {
	cleanup();
	await new Promise((resolve) => setTimeout(resolve, 0));
	window.matchMedia = realMatchMedia;
	window.history.pushState = realPush;
	window.history.back = realBack;
});

describe("Back closes an overlay", () => {
	test("an open overlay holds one history entry and Back closes it", () => {
		const onClose = mock(() => {});
		render(<Closable onClose={onClose} />);
		expect(pushes).toBe(1);

		pressBack();
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(pushes).toBe(1);

		pressBack();
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	test("an overlay that stays open after Back is guarded again", () => {
		const refuse = mock(() => {});
		render(<Overlay open close={refuse} />);
		expect(pushes).toBe(1);

		pressBack();
		expect(refuse).toHaveBeenCalledTimes(1);
		expect(pushes).toBe(2);

		pressBack();
		expect(refuse).toHaveBeenCalledTimes(2);
	});

	test("Back closes the top overlay first and keeps the entry for the rest", () => {
		const first = mock(() => {});
		const second = mock(() => {});
		render(
			<>
				<Closable onClose={first} />
				<Closable onClose={second} />
			</>,
		);
		expect(pushes).toBe(1);

		pressBack();
		expect(second).toHaveBeenCalledTimes(1);
		expect(first).toHaveBeenCalledTimes(0);
		expect(pushes).toBe(2);

		pressBack();
		expect(first).toHaveBeenCalledTimes(1);
	});

	test("does nothing on a wide screen with a mouse", () => {
		onPhone(false);
		const onClose = mock(() => {});
		render(<Closable onClose={onClose} />);
		expect(pushes).toBe(0);

		pressBack();
		expect(onClose).toHaveBeenCalledTimes(0);
	});

	test("a closed overlay holds no history entry", () => {
		render(<Overlay open={false} close={() => {}} />);
		expect(pushes).toBe(0);
	});
});
