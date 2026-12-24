import { jsonResponse } from "@/test/dom";
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { RichEditorApi } from "@/components/mail/rich-editor";

process.env.RAVEN_DESKTOP_BUILD = "1";

type Toast = { kind: string; title: string; description?: string; action?: { label: string; onClick: () => void } };
const toasts: Toast[] = [];
const push = (kind: string) => (title: string, o: Omit<Toast, "kind" | "title"> = {}) => void toasts.push({ kind, title, ...o });
mock.module("sonner", () => ({
	toast: Object.assign(push("plain"), { error: push("error"), success: push("success"), loading: push("loading"), dismiss: () => {} }),
}));

type Scheduled = { account: string; input: { id: string; draft: { to: string; subject: string; text: string }; draftUid?: string; mode: string; sendAt: string } };
const scheduled: Scheduled[] = [];
let refuse: string | null = null;
mock.module("@/lib/actions/scheduled", () => ({
	scheduleSendAction: async (account: string, input: Scheduled["input"]) => {
		scheduled.push({ account, input });
		if (refuse) return { ok: false, error: refuse };
		return { ok: true, data: { id: "11111111-1111-4111-8111-111111111111", dueAt: input.sendAt, subject: input.draft.subject, to: input.draft.to, files: 0, mode: input.mode, messageId: "<m@x>", state: "waiting", problem: null, createdAt: input.sendAt } };
	},
}));

const realActions = { ...(await import("@/lib/actions/mail")) };
mock.module("@/lib/actions/mail", () => ({
	...realActions,
	saveDraftAction: async () => ({ ok: true, data: { uid: "9" } }),
	discardDraftAction: async () => ({ ok: true, data: null }),
}));

const React = await import("react");
const { useComposeStore } = await import("@/lib/store/compose");

function StubEditor({ apiRef }: { apiRef: React.RefObject<RichEditorApi | null> }) {
	React.useEffect(() => {
		apiRef.current = { insertImages() {}, insertDraft() {} };
		return () => {
			apiRef.current = null;
		};
	}, [apiRef]);
	return <div className="ProseMirror" />;
}
mock.module("next/dynamic", () => ({ default: () => StubEditor }));

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;

const { render, screen, fireEvent, cleanup, act, waitFor } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { ComposeDock } = await import("./compose");
const { SEND_LATER_PROMISE } = await import("./send-later");
const { sendAtLabelWithZone, sendAtPresets } = await import("@/lib/scheduled/when");

const account = { key: "k", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const realFetch = globalThis.fetch;
const calls: { method: string; url: string; body?: unknown }[] = [];
const compose = () => useComposeStore.getState();

function mount(draft = { to: "ada@example.com", subject: "Plan", text: "See you there." }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<ComposeDock />
			</AccountProvider>
		</QueryClientProvider>,
	);
	act(() => {
		compose().openCompose("new", draft, { signature: false });
	});
}

async function openMenu() {
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Send later" }));
		await new Promise((r) => setTimeout(r, 20));
	});
	return screen.getByRole("menu");
}

async function pick(label: RegExp) {
	await openMenu();
	await act(async () => {
		fireEvent.click(screen.getByRole("menuitem", { name: label }));
		await new Promise((r) => setTimeout(r, 20));
	});
}

beforeEach(() => {
	toasts.length = 0;
	scheduled.length = 0;
	calls.length = 0;
	refuse = null;
	localStorage.clear();
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		calls.push({ method: init.method ?? "GET", url, body: init.body ? JSON.parse(String(init.body)) : undefined });
		if (String(url).startsWith("/api/scheduled")) {
			return jsonResponse({ ok: true, data: (init.method ?? "GET") === "GET" ? { items: [], sent: [] } : { draftUid: undefined } });
		}
		return jsonResponse({ ok: true, data: [] });
	}) as unknown as typeof fetch;
});

afterEach(() => {
	act(() => compose().closeCompose());
	cleanup();
	globalThis.fetch = realFetch;
});

afterAll(() => {
	delete process.env.RAVEN_DESKTOP_BUILD;
});

describe("Send later in compose (desktop)", () => {
	test("the menu says where the mail is sent from, and offers times", async () => {
		mount();
		const menu = await openMenu();
		expect(menu.textContent).toContain(SEND_LATER_PROMISE);
		const items = screen.getAllByRole("menuitem").map((item) => item.textContent ?? "");
		expect(items[0]).toStartWith("In 1 hour");
		expect(items.some((item) => item.startsWith("Tomorrow morning"))).toBe(true);
		expect(items.at(-1)).toBe("Pick a time…");
	});

	test("a preset schedules the message for that instant, closes compose, and never joins the undo-send queue", async () => {
		mount();
		const tomorrow = sendAtPresets(new Date()).find((preset) => preset.id === "tomorrow")!.at;
		await pick(/^Tomorrow morning/);
		await waitFor(() => expect(scheduled).toHaveLength(1));
		expect(scheduled[0]!.account).toBe("k");
		expect(scheduled[0]!.input).toMatchObject({ mode: "new", sendAt: tomorrow.toISOString(), draft: { to: "ada@example.com", subject: "Plan", text: "See you there." } });
		expect(scheduled[0]!.input.id).toMatch(/^[0-9a-f-]{36}$/);
		await waitFor(() => expect(compose().open).toBe(false));
		expect(calls.filter((c) => c.url === "/api/mail/send")).toEqual([]);
		expect(localStorage.getItem("em-compose-pending")).toBeNull();
		expect(toasts.filter((t) => t.kind === "loading" || /Sending in/.test(t.title))).toEqual([]);
		const done = toasts.find((t) => t.kind === "success")!;
		expect(done.title).toBe(`Scheduled for ${sendAtLabelWithZone(tomorrow)}`);
		expect(done.description).toBe(SEND_LATER_PROMISE);
	});

	test("Undo on the notice asks the server to put it back in Drafts", async () => {
		mount();
		await pick(/^In 1 hour/);
		await waitFor(() => expect(toasts.some((t) => t.kind === "success")).toBe(true));
		const undo = toasts.find((t) => t.kind === "success")!.action!;
		expect(undo.label).toBe("Undo");
		await act(async () => {
			undo.onClick();
			await new Promise((r) => setTimeout(r, 20));
		});
		expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
			url: "/api/scheduled",
			body: { id: "11111111-1111-4111-8111-111111111111", action: "to-drafts" },
		});
	});

	test("when the server says no, compose stays open with the message in it", async () => {
		refuse = "You have 50 scheduled messages. Send or cancel some first.";
		mount();
		await pick(/^In 1 hour/);
		await waitFor(() => expect(toasts.some((t) => t.kind === "error")).toBe(true));
		expect(toasts.find((t) => t.kind === "error")).toMatchObject({ title: refuse, description: "Your message is still in compose." });
		expect(compose().open).toBe(true);
		expect(compose().draft).toMatchObject({ to: "ada@example.com", subject: "Plan" });
		expect(toasts.some((t) => t.kind === "success")).toBe(false);
	});

	test.each([
		["no recipient", { to: " ", subject: "Plan", text: "x" }, "Add at least one recipient."],
		["a bad address", { to: "not-an-address", subject: "Plan", text: "x" }, '"not-an-address" isn\'t an email address.'],
	])("%s: nothing is scheduled", async (_label, draft, message) => {
		mount(draft);
		await pick(/^In 1 hour/);
		expect(toasts.map((t) => t.title)).toEqual([message]);
		expect(scheduled).toEqual([]);
		expect(compose().open).toBe(true);
	});

	test("Pick a time: a past time can't be confirmed, a future one schedules that instant", async () => {
		mount();
		await pick(/^Pick a time/);
		const input = screen.getByLabelText("Date and time") as HTMLInputElement;
		const confirm = screen.getByRole("button", { name: "Schedule" }) as HTMLButtonElement;
		fireEvent.change(input, { target: { value: "2020-01-01T09:00" } });
		expect(confirm.disabled).toBe(true);
		expect(screen.getByRole("status").textContent).toBe("Pick a time in the future.");

		const year = new Date().getFullYear() + 1;
		fireEvent.change(input, { target: { value: `${year}-03-02T08:15` } });
		expect(confirm.disabled).toBe(false);
		expect(screen.getByRole("status").textContent).toContain("at 08:15 (");
		await act(async () => {
			fireEvent.click(confirm);
			await new Promise((r) => setTimeout(r, 20));
		});
		await waitFor(() => expect(scheduled).toHaveLength(1));
		expect(scheduled[0]!.input.sendAt).toBe(new Date(year, 2, 2, 8, 15).toISOString());
	});

	test("pressing it again after a no is a new request, never a repeat of the old one", async () => {
		refuse = "The message could not be scheduled.";
		mount();
		await pick(/^In 1 hour/);
		await pick(/^In 1 hour/);
		expect(new Set(scheduled.map((s) => s.input.id)).size).toBe(2);
	});

	test("Send still sends now, through the undo-send queue", async () => {
		mount();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Send" }));
			await new Promise((r) => setTimeout(r, 20));
		});
		expect(scheduled).toEqual([]);
		expect(compose().open).toBe(false);
		expect(JSON.parse(localStorage.getItem("em-compose-pending") ?? "[]")).toHaveLength(1);
	});
});
