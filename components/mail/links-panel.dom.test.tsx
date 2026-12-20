import "@/test/dom";
import { afterEach, describe, expect, mock, test } from "bun:test";

const toasts: { kind: string; title: string; description?: string }[] = [];
mock.module("sonner", () => ({
	toast: {
		success: (title: string, o: { description?: string } = {}) => toasts.push({ kind: "success", title, ...o }),
		error: (title: string, o: { description?: string } = {}) => toasts.push({ kind: "error", title, ...o }),
	},
}));

const React = await import("react");
const { render, screen, within, fireEvent, cleanup, waitFor, act } = await import("@testing-library/react");
const { LinksSidebar, LinksTrigger } = await import("./links-panel");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { extractMailLinks } = await import("@/lib/mail/links");

const originalClipboard = navigator.clipboard;

function stubClipboard(writeText: (value: string) => Promise<void>) {
	Object.defineProperty(navigator, "clipboard", {
		value: { writeText },
		configurable: true,
		writable: true,
	});
}

afterEach(() => {
	cleanup();
	toasts.length = 0;
	Object.defineProperty(navigator, "clipboard", {
		value: originalClipboard,
		configurable: true,
		writable: true,
	});
});

const CLAUDE_HTML = `
	<div>
		<p>Sign in to Claude</p>
		<a href="https://claude.ai/magic-link?token=secret&amp;next=/chats">Sign in</a>
		<a href="https://support.anthropic.com/">Anthropic Support</a>
	</div>
`;

function Harness({ html, text = "", defaultOpen = false }: { html: string; text?: string; defaultOpen?: boolean }) {
	const [open, setOpen] = React.useState(defaultOpen);
	const links = React.useMemo(() => extractMailLinks({ html, text }), [html, text]);
	const triggerRef = React.useRef<HTMLButtonElement>(null);
	return (
		<TooltipProvider delay={0}>
			<LinksTrigger
				ref={triggerRef}
				count={links.length}
				open={open}
				controlsId="links-sidebar"
				onToggle={() => setOpen((v) => !v)}
			/>
			<LinksSidebar
				id="links-sidebar"
				links={links}
				open={open}
				onClose={() => setOpen(false)}
				returnFocusRef={triggerRef}
			/>
		</TooltipProvider>
	);
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const letTooltipSettle = () => act(tick);
const focusAndLetTooltipSettle = (el: HTMLElement) =>
	act(async () => {
		el.focus();
		await tick();
	});

describe("LinksTrigger & LinksSidebar", () => {
	test("starts closed, toggles open from trigger, and closes via button or Escape", async () => {
		render(<Harness html={CLAUDE_HTML} />);
		const trigger = screen.getByRole("button", { name: /Links\s*2/i });
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(screen.queryByRole("complementary", { name: "Links in this message" })).toBeNull();

		fireEvent.click(trigger);
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByRole("complementary", { name: "Links in this message" })).toBeTruthy();
		expect(screen.getByText("Sign in")).toBeTruthy();
		expect(screen.getByText("Anthropic Support")).toBeTruthy();

		const openLink = screen.getByRole("link", { name: "Open Sign in in browser" });
		expect(openLink.getAttribute("href")).toBe("https://claude.ai/magic-link?token=secret&next=/chats");
		expect(openLink.getAttribute("target")).toBe("_blank");
		expect(openLink.getAttribute("rel")).toBe("noopener noreferrer");

		fireEvent.click(screen.getByRole("button", { name: "Close links panel" }));
		expect(screen.queryByRole("complementary", { name: "Links in this message" })).toBeNull();
		await letTooltipSettle();

		fireEvent.click(trigger);
		expect(screen.getByRole("complementary", { name: "Links in this message" })).toBeTruthy();
		fireEvent.keyDown(window, { key: "Escape" });
		expect(screen.queryByRole("complementary", { name: "Links in this message" })).toBeNull();
	});

	test("returns focus to the trigger when the panel closes from inside it", async () => {
		render(<Harness html={CLAUDE_HTML} defaultOpen />);
		const trigger = screen.getByRole("button", { name: /Links\s*2/i });

		const close = screen.getByRole("button", { name: "Close links panel" });
		await focusAndLetTooltipSettle(close);
		fireEvent.click(close);
		expect(screen.queryByRole("complementary", { name: "Links in this message" })).toBeNull();
		expect(document.activeElement).toBe(trigger);
		await letTooltipSettle();

		fireEvent.click(trigger);
		await focusAndLetTooltipSettle(screen.getByRole("button", { name: "Copy link for Sign in" }));
		fireEvent.keyDown(window, { key: "Escape" });
		expect(screen.queryByRole("complementary", { name: "Links in this message" })).toBeNull();
		expect(document.activeElement).toBe(trigger);
		await letTooltipSettle();
	});

	test("returns focus to the trigger when nothing else holds it", async () => {
		render(<Harness html={CLAUDE_HTML} defaultOpen />);
		const trigger = screen.getByRole("button", { name: /Links\s*2/i });
		expect(document.activeElement).toBe(document.body);
		fireEvent.keyDown(window, { key: "Escape" });
		expect(document.activeElement).toBe(trigger);
		await letTooltipSettle();
	});

	test("leaves focus alone when it sits outside the panel", () => {
		const outside = document.createElement("button");
		document.body.append(outside);
		try {
			render(<Harness html={CLAUDE_HTML} defaultOpen />);
			outside.focus();
			fireEvent.keyDown(window, { key: "Escape" });
			expect(screen.queryByRole("complementary", { name: "Links in this message" })).toBeNull();
			expect(document.activeElement).toBe(outside);
		} finally {
			outside.remove();
		}
	});

	test("copies the decoded link url on click and shows copied feedback", async () => {
		const copied: string[] = [];
		stubClipboard(async (value) => {
			copied.push(value);
		});
		render(<Harness html={CLAUDE_HTML} defaultOpen />);
		fireEvent.click(screen.getByRole("button", { name: "Copy link for Sign in" }));
		await waitFor(() => expect(copied).toEqual(["https://claude.ai/magic-link?token=secret&next=/chats"]));
		expect(await screen.findByRole("button", { name: "Copied link for Sign in" })).toBeTruthy();
		await waitFor(() => expect(toasts).toEqual([{ kind: "success", title: "Link copied", description: "claude.ai" }]));
	});

	test("shows an error toast when clipboard copy fails", async () => {
		stubClipboard(async () => {
			throw new Error("denied");
		});
		render(<Harness html={CLAUDE_HTML} defaultOpen />);
		fireEvent.click(screen.getByRole("button", { name: "Copy link for Sign in" }));
		await waitFor(() => expect(toasts).toEqual([{ kind: "error", title: "Couldn't copy link" }]));
	});

	test("renders neither trigger nor sidebar when there are no web links", () => {
		const { container } = render(<Harness html='<p>Write to <a href="mailto:hi@example.com">us</a>.</p>' defaultOpen />);
		expect(container.innerHTML).toBe("");
	});

	test("hides the filter input under 10 links and shows it at 10 or more", () => {
		const nine = Array.from(
			{ length: 9 },
			(_, i) => `<a href="https://docs.example.com/item-${i}">Guide ${i}</a>`,
		).join("");
		const { unmount } = render(<Harness html={nine} defaultOpen />);
		expect(screen.queryByRole("searchbox", { name: "Filter links" })).toBeNull();
		unmount();

		const ten = Array.from(
			{ length: 10 },
			(_, i) => `<a href="https://docs.example.com/item-${i}">Guide ${i}</a>`,
		).join("");
		render(<Harness html={ten} defaultOpen />);
		const input = screen.getByRole("searchbox", { name: "Filter links" });
		fireEvent.change(input, { target: { value: "Guide 5" } });
		expect(screen.getByText("1/10")).toBeTruthy();
		expect(screen.getByText("Guide 5")).toBeTruthy();
		expect(screen.queryByText("Guide 0")).toBeNull();

		fireEvent.change(input, { target: { value: "nope" } });
		expect(screen.getByText(/No links match/)).toBeTruthy();

		fireEvent.keyDown(input, { key: "Escape" });
		const sidebar = screen.getByRole("complementary", { name: "Links in this message" });
		expect(sidebar).toBeTruthy();
		expect(within(sidebar).getByText("Guide 0")).toBeTruthy();
		expect(within(sidebar).getByText("10")).toBeTruthy();
	});

	test("flags plain http links and handles plain-text messages", () => {
		render(<Harness html="" text="Open http://internal.local:8080/status now" defaultOpen />);
		expect(screen.getByText("http")).toBeTruthy();
		expect(screen.getByText("internal.local:8080")).toBeTruthy();
		expect(screen.getByText("/status")).toBeTruthy();
	});

	test("shows the full link url in Raven's tooltip instead of a native title", async () => {
		const { container } = render(<Harness html={CLAUDE_HTML} defaultOpen />);
		expect(container.querySelector("[title]")).toBeNull();
		const button = screen.getByRole("button", { name: "Copy link for Sign in" });
		fireEvent.focus(button);
		await waitFor(() => {
			const popup = document.querySelector("[data-slot='tooltip-content']");
			expect(popup?.textContent).toBe("https://claude.ai/magic-link?token=secret&next=/chats");
		});
	});
});
