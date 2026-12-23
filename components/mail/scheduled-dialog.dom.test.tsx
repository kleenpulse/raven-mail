import { jsonResponse } from "@/test/dom";
import { afterAll, afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { ScheduledView } from "@/lib/scheduled/types";

process.env.RAVEN_DESKTOP_BUILD = "1";

type Toast = { kind: string; title: string; description?: string };
const toasts: Toast[] = [];
const push = (kind: string) => (title: string, o: { description?: string } = {}) => void toasts.push({ kind, title, ...o });
mock.module("sonner", () => ({
	toast: Object.assign(push("plain"), { error: push("error"), success: push("success"), warning: push("warning"), dismiss: () => {} }),
}));

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;

const { render, screen, fireEvent, cleanup, act, waitFor, within } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { bindAccount, unbindAccount } = await import("@/lib/account-bind");
const { showScheduled, useScheduledUi } = await import("@/lib/store/scheduled-ui");
const { ScheduledMount, ScheduledRailButton } = await import("./scheduled-dialog");

const account = { key: "k", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const realFetch = globalThis.fetch;
const calls: { method: string; url: string; body?: unknown }[] = [];
let server: ScheduledView[] = [];
let sendAnswer: unknown = { kind: "sent", sent: { subject: "Plan", to: "Ada", lateMs: 0 } };

const HOUR = 3_600_000;
const item = (over: Partial<ScheduledView> = {}): ScheduledView => ({
	id: crypto.randomUUID(),
	messageId: "<m@x>",
	subject: "Plan",
	to: "Ada",
	files: 0,
	mode: "new",
	dueAt: new Date(Date.now() + HOUR).toISOString(),
	state: "waiting",
	problem: null,
	createdAt: new Date().toISOString(),
	...over,
});

function mount(node: React.ReactNode = <ScheduledMount />) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>{node}</AccountProvider>
		</QueryClientProvider>,
	);
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
async function open() {
	mount();
	await settle();
	act(() => showScheduled());
	await settle();
	return screen.getByRole("dialog");
}
const rows = () => screen.getAllByRole("listitem");
const buttons = (row: HTMLElement) => within(row).queryAllByRole("button").map((b) => b.textContent);
const writes = () => calls.filter((c) => c.method !== "GET" && !(c.method === "POST" && c.url === "/api/scheduled"));

beforeEach(() => {
	toasts.length = 0;
	calls.length = 0;
	server = [];
	sendAnswer = { kind: "sent", sent: { subject: "Plan", to: "Ada", lateMs: 0 } };
	bindAccount("k");
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		const method = init.method ?? "GET";
		const body = init.body ? (JSON.parse(String(init.body)) as { id?: string; action?: string; sendAt?: string }) : undefined;
		calls.push({ method, url, body });
		if (!String(url).startsWith("/api/scheduled")) return jsonResponse({ ok: true, data: [] });
		if (method === "GET" || method === "POST") return jsonResponse({ ok: true, data: { items: server, sent: [] } });
		if (method === "DELETE") {
			const id = new URL(url, "http://x").searchParams.get("id");
			server = server.filter((s) => s.id !== id);
			return jsonResponse({ ok: true, data: null });
		}
		if (body?.action === "send") {
			if ((sendAnswer as { kind: string }).kind === "sent") server = server.filter((s) => s.id !== body.id);
			return jsonResponse({ ok: true, data: sendAnswer });
		}
		if (body?.action === "to-drafts") {
			server = server.filter((s) => s.id !== body.id);
			return jsonResponse({ ok: true, data: {} });
		}
		server = server.map((s) => (s.id === body?.id ? { ...s, dueAt: body.sendAt!, state: "waiting", problem: null } : s));
		return jsonResponse({ ok: true, data: server.find((s) => s.id === body?.id) });
	}) as unknown as typeof fetch;
});

afterEach(() => {
	setSystemTime();
	cleanup();
	globalThis.fetch = realFetch;
	unbindAccount();
	act(() => showScheduled(false));
});

afterAll(() => {
	delete process.env.RAVEN_DESKTOP_BUILD;
});

describe("the scheduled messages list", () => {
	test("says where mail is sent from, and what an empty list means", async () => {
		const dialog = await open();
		expect(dialog.textContent).toContain("Raven must be running at that time");
		expect(dialog.textContent).toContain("If that is more than an hour late, Raven asks you first.");
		expect(dialog.textContent).toContain("Nothing is scheduled.");
	});

	test("each row says when it goes, whether it went, and offers only what is possible", async () => {
		setSystemTime(new Date("2026-12-23T12:00:00Z"));
		server = [
			item({ subject: "Waiting one", files: 2 }),
			item({ subject: "Late one", state: "late", dueAt: new Date(Date.now() - 3 * HOUR).toISOString() }),
			item({ subject: "Unsure one", state: "held", problem: "unsure" }),
			item({ subject: "Going now", state: "sending", dueAt: new Date(Date.now() - 1000).toISOString() }),
			item({ subject: "", to: "", state: "unreadable" }),
		];
		await open();
		const [waiting, late, unsure, sending, unreadable] = rows();
		expect(waiting!.textContent).toMatch(/Waiting oneTo Ada · Sends today at \d\d:\d\d \(UTC\) · 2 files/);
		expect(within(waiting!).queryByRole("alert")).toBeNull();
		expect(buttons(waiting!)).toEqual(["Send now", "New time", "Edit", "Delete"]);

		expect(late!.textContent).toContain("Was due today at");
		expect(within(late!).getByRole("alert").textContent).toBe("Not sent. Raven was not running at that time.");

		expect(within(unsure!).getByRole("alert").textContent).toBe("This may have been sent. Check Sent before you send it again.");
		expect(buttons(unsure!)).toEqual(["Send again", "New time", "Edit", "Delete"]);

		expect(within(sending!).getByRole("status").textContent).toBe("Sending now.");
		expect(buttons(sending!)).toEqual([]);

		expect(unreadable!.textContent).toContain("A message Raven can't read");
		expect(buttons(unreadable!)).toEqual(["Delete"]);
	});

	test("Send now sends that one and takes it off the list", async () => {
		server = [item({ subject: "Late one", state: "late" })];
		await open();
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Send now" }));
		await waitFor(() => expect(screen.queryAllByRole("listitem")).toHaveLength(0));
		expect(writes()).toEqual([{ method: "PATCH", url: "/api/scheduled", body: { id: expect.any(String), action: "send" } }]);
		expect(toasts.find((t) => t.kind === "success")).toMatchObject({ title: "Scheduled message sent" });
	});

	test("Send now that fails says it was not sent, and the row stays", async () => {
		server = [item()];
		sendAnswer = { kind: "kept", problem: "sign-in" };
		await open();
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Send now" }));
		await waitFor(() => expect(toasts.some((t) => t.kind === "error")).toBe(true));
		expect(toasts.find((t) => t.kind === "error")).toMatchObject({ title: "Not sent", description: expect.stringContaining("password") });
		expect(rows()).toHaveLength(1);
	});

	test("Send now on a late mail with no connection does not promise another try", async () => {
		server = [item({ state: "late" })];
		sendAnswer = { kind: "kept", problem: "offline" };
		await open();
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Send now" }));
		await waitFor(() => expect(toasts.some((t) => t.title === "Not sent")).toBe(true));
		expect(toasts.find((t) => t.title === "Not sent")).toEqual({
			kind: "error",
			title: "Not sent",
			description: "Raven can't reach the mail server. Try again when you are online.",
		});
	});

	test("Delete asks twice, and only the second click deletes", async () => {
		server = [item()];
		await open();
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Delete" }));
		expect(writes()).toEqual([]);
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Delete for good" }));
		await waitFor(() => expect(screen.queryAllByRole("listitem")).toHaveLength(0));
		expect(writes()).toEqual([{ method: "DELETE", url: expect.stringMatching(/^\/api\/scheduled\?id=[0-9a-f-]{36}$/), body: undefined }]);
	});

	test("New time moves it to the picked instant", async () => {
		server = [item({ state: "late" })];
		await open();
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "New time" }));
		await settle();
		const year = new Date().getFullYear() + 1;
		fireEvent.change(screen.getByLabelText("Date and time"), { target: { value: `${year}-03-02T08:15` } });
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Move" }));
			await new Promise((r) => setTimeout(r, 30));
		});
		expect(writes()).toEqual([
			{ method: "PATCH", url: "/api/scheduled", body: { id: server[0]!.id, action: "reschedule", sendAt: new Date(year, 2, 2, 8, 15).toISOString() } },
		]);
		expect(toasts.find((t) => t.kind === "success")!.title).toStartWith("Scheduled for 2 Mar");
	});

	test("Edit puts it back in Drafts and closes the list", async () => {
		server = [item()];
		await open();
		fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Edit" }));
		await waitFor(() => expect(useScheduledUi.getState().open).toBe(false));
		expect(writes()).toEqual([{ method: "PATCH", url: "/api/scheduled", body: { id: expect.any(String), action: "to-drafts" } }]);
		expect(toasts.find((t) => t.kind === "plain")).toMatchObject({ title: "Not scheduled any more", description: "The message is in Drafts." });
	});
});

describe("the Scheduled button in the rail", () => {
	test("is absent with nothing scheduled", async () => {
		mount(<ScheduledRailButton />);
		await settle();
		expect(screen.queryByRole("button")).toBeNull();
	});

	test("counts what waits, and when something was not sent it counts that instead", async () => {
		server = [item(), item()];
		const view = mount(<ScheduledRailButton />);
		await settle();
		expect(screen.getByRole("button").getAttribute("aria-label")).toBe("Scheduled: 2");
		view.unmount();

		server = [item(), item({ state: "late" }), item({ state: "held", problem: "unsure" })];
		mount(<ScheduledRailButton />);
		await settle();
		const button = screen.getByRole("button");
		expect(button.getAttribute("aria-label")).toBe("Scheduled: 2 not sent");
		fireEvent.click(button);
		expect(useScheduledUi.getState().open).toBe(true);
	});
});
