import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, expect, test } from "bun:test";

delete process.env.RAVEN_DESKTOP_BUILD;

const { render, cleanup, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { bindAccount, unbindAccount } = await import("@/lib/account-bind");
const { ScheduledMount, ScheduledRailButton } = await import("@/components/mail/scheduled-dialog");
const { SEND_LATER, useScheduled, useScheduledRunner } = await import("./use-scheduled");

const home = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const realFetch = globalThis.fetch;
let asked: string[] = [];

function Everything() {
	useScheduledRunner();
	useScheduled();
	return (
		<>
			<ScheduledMount />
			<ScheduledRailButton />
		</>
	);
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
	asked = [];
	bindAccount("k-home");
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		if (String(url).includes("/api/scheduled")) asked.push(`${init.method ?? "GET"} ${url}`);
		return jsonResponse({ ok: false, error: "Not found.", code: "not_found" }, 404);
	}) as unknown as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = realFetch;
	unbindAccount();
});

test("on the web build nothing asks the server about scheduled mail, on start or when the window wakes", async () => {
	expect(SEND_LATER).toBe(false);
	const view = render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<AccountProvider account={home}>
				<Everything />
			</AccountProvider>
		</QueryClientProvider>,
	);
	await settle();
	for (const event of ["focus", "online"]) {
		window.dispatchEvent(new Event(event));
		await settle();
	}
	document.dispatchEvent(new Event("visibilitychange"));
	await settle();
	expect(asked).toEqual([]);
	expect(view.container.innerHTML).toBe("");
});
