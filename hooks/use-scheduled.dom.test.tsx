import { jsonResponse } from "@/test/dom";
import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { ScheduledList, ScheduledView, SentScheduled } from "@/lib/scheduled/types";

process.env.RAVEN_DESKTOP_BUILD = "1";

type Toast = { kind: string; title: string; id?: string; description?: string; duration?: number; action?: { label: string; onClick: () => void } };
const toasts: Toast[] = [];
const push = (kind: string) => (title: string, o: Omit<Toast, "kind" | "title"> = {}) => void toasts.push({ kind, title, ...o });
mock.module("sonner", () => ({
	toast: Object.assign(push("plain"), { error: push("error"), success: push("success"), warning: push("warning"), dismiss: () => {} }),
}));

const { render, cleanup, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { bindAccount, unbindAccount } = await import("@/lib/account-bind");
const { setSwitcher } = await import("@/lib/account-pick");
const { qk } = await import("@/lib/query-keys");
const { useScheduledUi, showScheduled } = await import("@/lib/store/scheduled-ui");
const { useScheduledRunner } = await import("./use-scheduled");

const home = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const work = { key: "k-work", email: "me@work.example", displayName: "Work", provider: "custom", jev: { source: null, hint: null } } as never;
const realFetch = globalThis.fetch;

let posts: { account: string | null }[] = [];
let answer: ScheduledList = { items: [], sent: [] };
let hold: Promise<void> | null = null;
let failing = false;
let client: InstanceType<typeof QueryClient>;

const item = (over: Partial<ScheduledView> = {}): ScheduledView => ({
	id: crypto.randomUUID(),
	messageId: "<m@x>",
	subject: "Plan",
	to: "Ada",
	files: 0,
	mode: "new",
	dueAt: new Date(Date.now() + 3_600_000).toISOString(),
	state: "waiting",
	problem: null,
	createdAt: new Date().toISOString(),
	...over,
});

function Runner() {
	useScheduledRunner();
	return null;
}

function mount(account = home) {
	return render(
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<Runner />
			</AccountProvider>
		</QueryClientProvider>,
	);
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
const wake = async (event = "focus") => {
	window.dispatchEvent(new Event(event));
	await settle();
};

beforeEach(() => {
	toasts.length = 0;
	posts = [];
	answer = { items: [], sent: [] };
	hold = null;
	failing = false;
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	bindAccount("k-home");
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		if (url !== "/api/scheduled" || init.method !== "POST") return jsonResponse({ ok: true, data: [] });
		posts.push({ account: new Headers(init.headers).get("x-raven-account") });
		if (hold) await hold;
		if (failing) return jsonResponse({ ok: false, error: "down", code: "db_unavailable" }, 503);
		return jsonResponse({ ok: true, data: answer });
	}) as unknown as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = realFetch;
	unbindAccount();
	setSwitcher(null);
	showScheduled(false);
});

afterAll(() => {
	delete process.env.RAVEN_DESKTOP_BUILD;
});

describe("the scheduled-mail runner", () => {
	test("on start it asks the server once, for its own mailbox, and keeps the list", async () => {
		answer = { items: [item()], sent: [] };
		mount();
		await settle();
		expect(posts).toEqual([{ account: "k-home" }]);
		expect(client.getQueryData<ScheduledView[]>(qk.scheduled("me@home.example"))).toEqual(answer.items);
	});

	test("with nothing due it stays quiet, however often the window wakes", async () => {
		answer = { items: [item()], sent: [] };
		mount();
		await settle();
		for (const event of ["focus", "online", "focus"]) await wake(event);
		document.dispatchEvent(new Event("visibilitychange"));
		await settle();
		expect(posts).toHaveLength(1);
	});

	test("once a mail's time has come, the next wake runs it", async () => {
		answer = { items: [item({ dueAt: new Date(Date.now() + 150).toISOString() })], sent: [] };
		mount();
		await settle();
		await wake();
		expect(posts).toHaveLength(1);
		await new Promise((resolve) => setTimeout(resolve, 200));
		answer = { items: [], sent: [{ subject: "Plan", to: "Ada", lateMs: 0 }] };
		await wake();
		expect(posts).toHaveLength(2);
		expect(toasts).toEqual([expect.objectContaining({ kind: "success", title: "Scheduled message sent", description: "Plan, to Ada" })]);
		expect(client.getQueryData<ScheduledView[]>(qk.scheduled("me@home.example"))).toEqual([]);
	});

	test("a run still in flight is never doubled", async () => {
		let release = () => {};
		hold = new Promise<void>((resolve) => (release = resolve));
		mount();
		await settle();
		for (let i = 0; i < 5; i++) await wake();
		expect(posts).toHaveLength(1);
		release();
		await settle();
	});

	test("a failed first run is tried again on the next wake", async () => {
		failing = true;
		mount();
		await settle();
		failing = false;
		await wake();
		expect(posts).toHaveLength(2);
		await wake();
		expect(posts).toHaveLength(2);
	});

	test("a mail sent late says how late and why", async () => {
		const sent: SentScheduled = { subject: "", to: "Ada", lateMs: 20 * 60_000 };
		answer = { items: [], sent: [sent] };
		mount();
		await settle();
		expect(toasts[0]).toMatchObject({
			kind: "success",
			description: "(no subject), to Ada Sent 20 minutes late, because Raven was not running at its time.",
		});
	});

	test("mail that was not sent gets one lasting notice, with a way to the list", async () => {
		const late = item({ state: "late", dueAt: new Date(Date.now() - 7_200_000).toISOString() });
		const unsure = item({ state: "held", problem: "unsure", subject: "Offer" });
		answer = { items: [late, unsure, item({ state: "sending", dueAt: new Date(Date.now() - 1000).toISOString() })], sent: [] };
		mount();
		await settle();
		await wake();
		await wake();
		expect(posts.length).toBeGreaterThanOrEqual(2);
		const notices = toasts.filter((t) => t.kind === "error");
		expect(notices.map((t) => [t.id, t.title, t.duration])).toEqual([
			[`scheduled-${late.id}`, "A scheduled message was not sent", Infinity],
			[`scheduled-${unsure.id}`, "A scheduled message may not have been sent", Infinity],
		]);
		expect(notices[0]!.description).toBe("Plan, to Ada Not sent. Raven was not running at that time.");
		expect(notices[1]!.description).toBe("Offer, to Ada This may have been sent. Check Sent before you send it again.");
		expect(useScheduledUi.getState().open).toBe(false);
		notices[0]!.action!.onClick();
		expect(useScheduledUi.getState().open).toBe(true);
	});

	test("another signed-in mailbox runs its own mail, names itself, and Review goes there", async () => {
		const switched: string[] = [];
		setSwitcher((account) => void switched.push(account));
		const held = item({ state: "held", problem: "sign-in" });
		answer = { items: [held], sent: [{ subject: "Plan", to: "Ada", lateMs: 0 }] };
		mount(work);
		await settle();
		expect(posts).toEqual([{ account: "k-work" }]);
		expect(toasts.find((t) => t.kind === "success")!.description).toBe("Plan, to Ada From me@work.example.");
		const notice = toasts.find((t) => t.kind === "error")!;
		expect(notice.description).toEndWith("In me@work.example.");
		notice.action!.onClick();
		expect(switched).toEqual(["k-work"]);
		expect(useScheduledUi.getState().open).toBe(true);
	});

	test("it sets one timer and three listeners, and takes them all down again", async () => {
		const set = spyOn(globalThis, "setInterval");
		const clear = spyOn(globalThis, "clearInterval");
		try {
			for (let round = 0; round < 4; round++) {
				const view = mount();
				await settle();
				view.unmount();
			}
			const timers = set.mock.calls.filter(([, ms]) => ms === 30_000);
			expect(timers).toHaveLength(4);
			const ids = set.mock.results.filter((_, i) => set.mock.calls[i]![1] === 30_000).map((r) => r.value);
			for (const id of ids) expect(clear.mock.calls.some(([cleared]) => cleared === id)).toBe(true);
			posts = [];
			await wake();
			await wake("online");
			document.dispatchEvent(new Event("visibilitychange"));
			await settle();
			expect(posts).toEqual([]);
		} finally {
			set.mockRestore();
			clear.mockRestore();
		}
	});
});
