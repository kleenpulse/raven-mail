import { jsonResponse } from "@/test/dom";
import { afterEach, describe, expect, mock, test } from "bun:test";

const toasts: { kind: string; title: string; description?: string }[] = [];
mock.module("sonner", () => ({
	toast: {
		success: (title: string, o: { description?: string } = {}) => toasts.push({ kind: "success", title, ...o }),
		error: (title: string, o: { description?: string } = {}) => toasts.push({ kind: "error", title, ...o }),
	},
}));

const React = await import("react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { render, screen, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { Sidebar } = await import("./sidebar");
const { qk } = await import("@/lib/query-keys");

const originalClipboard = navigator.clipboard;
const originalFetch = globalThis.fetch;

const account = {
	key: "k",
	email: "dev@localhost",
	displayName: "Dev User",
	provider: "dev · local mailbox",
	jev: { source: null, hint: null },
} as never;

function stubClipboard(writeText: (value: string) => Promise<void>) {
	Object.defineProperty(navigator, "clipboard", {
		value: { writeText },
		configurable: true,
		writable: true,
	});
}

function renderSidebar() {
	globalThis.fetch = (async () => jsonResponse({ ok: true, data: [] })) as unknown as typeof fetch;
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	client.setQueryData(qk.folders("k"), []);
	return render(
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<TooltipProvider delay={0}>
					<Sidebar folder="INBOX" onSelectFolder={() => {}} />
				</TooltipProvider>
			</AccountProvider>
		</QueryClientProvider>,
	);
}

afterEach(() => {
	cleanup();
	toasts.length = 0;
	globalThis.fetch = originalFetch;
	Object.defineProperty(navigator, "clipboard", {
		value: originalClipboard,
		configurable: true,
		writable: true,
	});
});

describe("Sidebar account email copy", () => {
	test("copies the account email on click and updates tooltip and toast", async () => {
		const copied: string[] = [];
		stubClipboard(async (value) => {
			copied.push(value);
		});
		renderSidebar();
		const button = screen.getByRole("button", { name: "Copy dev@localhost" });
		fireEvent.focus(button);
		await waitFor(() => expect(screen.getByText("Click to copy")).toBeTruthy());

		fireEvent.click(button);
		await waitFor(() => expect(copied).toEqual(["dev@localhost"]));
		expect(screen.getByRole("button", { name: "Copied dev@localhost" })).toBeTruthy();
		await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());
		expect(toasts).toEqual([{ kind: "success", title: "Email address copied", description: "dev@localhost" }]);
	});

	test("shows an error toast when copying fails", async () => {
		stubClipboard(async () => {
			throw new Error("denied");
		});
		renderSidebar();
		fireEvent.click(screen.getByRole("button", { name: "Copy dev@localhost" }));
		await waitFor(() => expect(toasts).toEqual([{ kind: "error", title: "Couldn't copy email address" }]));
	});
});
