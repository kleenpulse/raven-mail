import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";
import type { OutgoingSend } from "@/hooks/use-undo-send";

type Click = (event: { preventDefault: () => void }) => void;
type Toast = { kind: string; title: string; id?: string; description?: string; action?: { label: string; onClick: Click } };
const toasts: Toast[] = [];
const push = (kind: string) => (title: string, o: Omit<Toast, "kind" | "title"> = {}) => void toasts.push({ kind, title, ...o });
mock.module("sonner", () => ({
	toast: Object.assign(push("plain"), { error: push("error"), success: push("success"), loading: push("loading"), dismiss: () => {} }),
}));

type SendInput = { sendId?: string };
type Answer = { ok: true; data: { messageId: string } } | { ok: false; error: string; cancelled?: true };
const sends: { account: string; input: SendInput; answer: (res: Answer) => void }[] = [];
const realActions = { ...(await import("@/lib/actions/mail")) };
mock.module("@/lib/actions/mail", () => ({
	...realActions,
	sendMessageAction: (account: string, input: SendInput) =>
		new Promise<Answer>((answer) => void sends.push({ account, input, answer })),
}));

const React = await import("react");
const { render, cleanup, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { AccountsProvider, AccountScope } = await import("@/components/providers/account-provider");
const { unbindAccount } = await import("@/lib/account-bind");
const { setPick } = await import("@/lib/account-pick");
const { ACCOUNT_HEADER } = await import("@/lib/account-request");
const { resetPrefs, setPref } = await import("@/lib/prefs/store");
const { useComposeStore } = await import("@/lib/store/compose");
const { sendWaitingNow, useUndoSend } = await import("./use-undo-send");
const { showPage, touchScreen } = await import("@/test/helpers/phone");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const realFetch = globalThis.fetch;
const posts: { url: string; account: string | null; body: unknown }[] = [];
const sender: { current: (outgoing: OutgoingSend) => void } = { current: () => {} };
const send = (outgoing: OutgoingSend) => sender.current(outgoing);

function Probe() {
	const undoSend = useUndoSend({ draftsFolder: null });
	React.useEffect(() => {
		sender.current = undoSend;
	}, [undoSend]);
	return null;
}

function mount(accounts: Account[]) {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<NuqsTestingAdapter hasMemory>
				<AccountsProvider accounts={accounts} initial={home.key}>
					<AccountScope>
						<Probe />
					</AccountScope>
				</AccountsProvider>
			</NuqsTestingAdapter>
		</QueryClientProvider>,
	);
}

const message = (): OutgoingSend => ({ mode: "new", draft: { to: "ada@example.com", subject: "Plan", text: "See you there." }, attachments: [] });
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const last = () => toasts.at(-1)!;

async function sendNow(accounts: Account[]) {
	mount(accounts);
	await act(async () => send(message()));
	await tick();
}

beforeEach(() => {
	toasts.length = 0;
	sends.length = 0;
	posts.length = 0;
	localStorage.clear();
	setPref("mail.undoSend", 0);
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		if ((init.method ?? "GET") === "POST") {
			posts.push({ url: String(url), account: new Headers(init.headers).get(ACCOUNT_HEADER), body: init.body ? JSON.parse(String(init.body)) : undefined });
		}
		return jsonResponse({ ok: true, data: null });
	}) as unknown as typeof fetch;
});

afterEach(async () => {
	for (const pending of sends.splice(0)) pending.answer({ ok: true, data: { messageId: "<m@x>" } });
	await sendWaitingNow();
	await tick();
	act(() => useComposeStore.getState().closeCompose());
	cleanup();
	globalThis.fetch = realFetch;
	touchScreen(false);
	showPage("visible");
	resetPrefs();
	setPick(null);
	unbindAccount();
});

describe("the send toasts name the mailbox", () => {
	test("with several mailboxes, the countdown and Sending… both say which one the mail leaves from", async () => {
		setPref("mail.undoSend", 5000);
		mount([home, work]);
		await act(async () => send(message()));
		expect(last().title).toBe("Sending in 5s");
		expect(last().description).toBe("From me@home.example");
		expect(last().action?.label).toBe("Undo");
		await act(async () => void sendWaitingNow());
		await tick();
		expect(last()).toMatchObject({ kind: "loading", title: "Sending…", description: "From me@home.example" });
	});

	test("with one mailbox there is nothing to tell apart, so no label", async () => {
		await sendNow([home]);
		expect(last()).toMatchObject({ kind: "loading", title: "Sending…" });
		expect(last().description).toBeUndefined();
	});
});

describe("leaving Raven inside the undo window", () => {
	test("on a phone the mail goes at once, since the phone may stop the page", async () => {
		touchScreen(true);
		setPref("mail.undoSend", 30_000);
		mount([home]);
		await act(async () => send(message()));
		expect(sends).toHaveLength(0);
		act(() => showPage("hidden"));
		await tick();
		expect(sends).toHaveLength(1);
		expect(last()).toMatchObject({ kind: "loading", title: "Sending…" });
	});

	test("on a computer a hidden tab keeps the undo window", async () => {
		setPref("mail.undoSend", 30_000);
		mount([home]);
		await act(async () => send(message()));
		act(() => showPage("hidden"));
		await tick();
		expect(sends).toHaveLength(0);
		await act(async () => last().action!.onClick({ preventDefault: () => {} }));
		expect(useComposeStore.getState()).toMatchObject({ open: true, draft: { subject: "Plan" } });
	});
});

describe("Cancel while the message is sending", () => {
	test("Sending… offers Cancel, and the send carries the id the cancel will name", async () => {
		await sendNow([home, work]);
		expect(last().action?.label).toBe("Cancel");
		expect(sends).toHaveLength(1);
		expect(sends[0]!.account).toBe(home.key);
		expect(sends[0]!.input.sendId).toBe(last().id!);
	});

	test("Cancel tells the server which send to stop; once it stops, the message is back in compose", async () => {
		await sendNow([home, work]);
		const id = last().id!;
		let kept = false;
		await act(async () => last().action!.onClick({ preventDefault: () => void (kept = true) }));
		expect(kept).toBe(true);
		expect(posts).toEqual([{ url: "/api/mail/send/cancel", account: home.key, body: { id } }]);
		expect(last()).toMatchObject({ kind: "loading", title: "Cancelling…", id });
		expect(last().action).toBeUndefined();
		expect(useComposeStore.getState().open).toBe(false);

		await act(async () => sends[0]!.answer({ ok: false, error: "Not sent.", cancelled: true }));
		await tick();
		expect(last()).toMatchObject({ kind: "plain", title: "Not sent", description: "It's back in compose.", id });
		expect(useComposeStore.getState().open).toBe(true);
		expect(useComposeStore.getState().draft.subject).toBe("Plan");
		expect(localStorage.getItem("em-compose-pending")).toBeNull();
	});

	test("a second click does not ask twice", async () => {
		await sendNow([home]);
		const cancel = last().action!.onClick;
		await act(async () => {
			cancel({ preventDefault() {} });
			cancel({ preventDefault() {} });
		});
		expect(posts).toHaveLength(1);
	});

	test("too late: the message went, and the toast says so plainly", async () => {
		await sendNow([home]);
		await act(async () => last().action!.onClick({ preventDefault() {} }));
		await act(async () => sends[0]!.answer({ ok: true, data: { messageId: "<m@x>" } }));
		await tick();
		expect(last()).toMatchObject({ kind: "success", title: "Message sent", description: "It had already gone when you cancelled." });
		expect(useComposeStore.getState().open).toBe(false);
	});

	test("a send nobody cancelled ends as before, with no note", async () => {
		await sendNow([home]);
		await act(async () => sends[0]!.answer({ ok: true, data: { messageId: "<m@x>" } }));
		await tick();
		expect(last()).toMatchObject({ kind: "success", title: "Message sent" });
		expect(last().description).toBeUndefined();
		expect(posts).toEqual([]);
	});
});
