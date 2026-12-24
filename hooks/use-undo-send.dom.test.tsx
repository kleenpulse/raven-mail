import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { onlineManager } from "@tanstack/react-query";
import type { Account } from "@/components/providers/account-provider";
import type { OutgoingSend } from "@/hooks/use-undo-send";

type Click = (event: { preventDefault: () => void }) => void;
type Toast = { kind: string; title: string; id?: string; description?: string; duration?: number; action?: { label: string; onClick: Click } };
const toasts: Toast[] = [];
const push = (kind: string) => (title: string, o: Omit<Toast, "kind" | "title"> = {}) => void toasts.push({ kind, title, ...o });
mock.module("sonner", () => ({
	toast: Object.assign(push("plain"), { error: push("error"), success: push("success"), loading: push("loading"), dismiss: () => {} }),
}));

type SendInput = { sendId: string; resendOf?: string; draft: { subject: string; text: string } };
type Send = { account: string | null; input: SendInput; answer: (body: unknown, status?: number) => void; drop: () => void };
const sends: Send[] = [];
const knocks: string[] = [];
let doorOpen: number | null = 405;
const WENT = { ok: true, data: { messageId: "<m@x>" } };

const React = await import("react");
const { render, cleanup, act, waitFor } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { AccountsProvider, AccountScope } = await import("@/components/providers/account-provider");
const { accountStorageKey, unbindAccount } = await import("@/lib/account-bind");
const { setPick } = await import("@/lib/account-pick");
const { ACCOUNT_HEADER } = await import("@/lib/account-request");
const { resetPrefs, setPref } = await import("@/lib/prefs/store");
const { forgetCompose, useComposeStore } = await import("@/lib/store/compose");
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
	knocks.length = 0;
	doorOpen = 405;
	posts.length = 0;
	localStorage.clear();
	setPref("mail.undoSend", 0);
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		if (init.method === "HEAD") {
			knocks.push(url);
			if (!doorOpen) throw new TypeError("Failed to fetch");
			return new Response(null, { status: doorOpen });
		}
		if (url === "/api/mail/send") {
			const { promise, resolve, reject } = Promise.withResolvers<Response>();
			sends.push({
				account: new Headers(init.headers).get(ACCOUNT_HEADER),
				input: JSON.parse(String(init.body)) as SendInput,
				answer: (body, status = 200) => resolve(Response.json(body, { status })),
				drop: () => reject(new TypeError("Failed to fetch")),
			});
			return promise;
		}
		if ((init.method ?? "GET") === "POST") {
			posts.push({ url: String(url), account: new Headers(init.headers).get(ACCOUNT_HEADER), body: init.body ? JSON.parse(String(init.body)) : undefined });
		}
		return jsonResponse({ ok: true, data: null });
	}) as unknown as typeof fetch;
});

afterEach(async () => {
	act(() => onlineManager.setOnline(true));
	for (const pending of sends.splice(0)) pending.answer(WENT);
	void sendWaitingNow();
	await tick();
	for (const pending of sends.splice(0)) pending.answer(WENT);
	await tick();
	act(() => useComposeStore.getState().closeCompose());
	cleanup();
	globalThis.fetch = realFetch;
	touchScreen(false);
	showPage("visible");
	resetPrefs();
	setPick(null);
	unbindAccount();
	forgetCompose();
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

		await act(async () => sends[0]!.answer({ ok: false, error: "Not sent.", code: "cancelled" }));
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
		await act(async () => sends[0]!.answer(WENT));
		await tick();
		expect(last()).toMatchObject({ kind: "success", title: "Message sent", description: "It had already gone when you cancelled." });
		expect(useComposeStore.getState().open).toBe(false);
	});

	test("a send nobody cancelled ends as before, with no note", async () => {
		await sendNow([home]);
		await act(async () => sends[0]!.answer(WENT));
		await tick();
		expect(last()).toMatchObject({ kind: "success", title: "Message sent" });
		expect(last().description).toBeUndefined();
		expect(posts).toEqual([]);
	});
});

const compose = () => useComposeStore.getState();
const stored = () => JSON.parse(localStorage.getItem("em-compose-pending") ?? "[]") as { id: string; sending?: boolean }[];
const settle = async (how: () => void) => {
	await act(async () => how());
	await tick();
};

describe("the answer to a send never comes", () => {
	test("Raven asks once, says it may have been sent, and puts the message back", async () => {
		await sendNow([home]);
		const { id } = last();
		await settle(() => sends[0]!.drop());
		expect(sends).toHaveLength(1);
		expect(last()).toMatchObject({
			kind: "plain",
			title: "This message may have been sent",
			description: "It's back in compose. Check Sent before you send it again.",
			duration: Infinity,
			id,
		});
		expect(compose()).toMatchObject({ open: true, draft: { subject: "Plan", text: "See you there." } });
		expect(stored()).toMatchObject([{ id, sending: true }]);
		expect(toasts.some((t) => /wasn't sent|Not sent|Message sent/.test(`${t.title} ${t.description}`))).toBe(false);
	});

	test("a page that dies while it hears about it: the next load still says so", async () => {
		await sendNow([home]);
		const first = sends[0]!.input.sendId;
		await settle(() => sends[0]!.drop());
		const kept = localStorage.getItem("em-compose-pending");
		cleanup();
		unbindAccount();
		forgetCompose();
		act(() => compose().closeCompose());
		toasts.length = 0;
		localStorage.setItem("em-compose-pending", kept!);
		mount([home]);
		await tick();
		expect(last()).toMatchObject({ title: "This message may have been sent", description: "Check Sent before you send it again." });
		expect(compose()).toMatchObject({ open: true, draft: { subject: "Plan" }, resendOf: first });
	});

	test("leaving for a page that loads slowly: the record waits for a minute, not five seconds", async () => {
		const real = globalThis.setTimeout;
		const checks: (() => void)[] = [];
		globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) =>
			ms === 5_000 ? checks.push(run) : real(run, ms, ...rest)) as unknown as typeof setTimeout;
		try {
			await sendNow([home]);
			window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
			await settle(() => sends[0]!.drop());
			checks.shift()!();
			expect(stored()).toHaveLength(1);
			setSystemTime(new Date(Date.now() + 61_000));
			checks.shift()!();
			expect(stored()).toEqual([]);
			expect(checks).toEqual([]);
		} finally {
			globalThis.setTimeout = real;
			setSystemTime();
		}
	});

	test("while the page lives, its other mailbox views don't bring the message back a second time", async () => {
		const held = new Set<string>();
		const locks = {
			request: async (name: string, run: () => unknown) => {
				held.add(name);
				await run();
				held.delete(name);
			},
			query: async () => ({ held: [...held].map((name) => ({ name })) }),
		};
		Object.defineProperty(navigator, "locks", { configurable: true, value: locks });
		try {
			await sendNow([home]);
			await settle(() => sends[0]!.drop());
			const shown = toasts.length;
			cleanup();
			mount([home]);
			await tick();
			expect(toasts).toHaveLength(shown);
			expect(stored()).toHaveLength(1);
		} finally {
			Reflect.deleteProperty(navigator, "locks");
		}
	});

	test("a second try that was still waiting for Undo: the first one may have gone", async () => {
		const first = crypto.randomUUID();
		const record = { id: crypto.randomUUID(), until: 1, mode: "new", draft: message().draft, files: 0, account: home.key, resendOf: first };
		localStorage.setItem("em-compose-pending", JSON.stringify([record]));
		mount([home]);
		await tick();
		expect(last()).toMatchObject({ title: "This message may have been sent", description: "Check Sent before you send it again." });
		expect(compose()).toMatchObject({ open: true, resendOf: first });
	});

	test("sent again as it was, it goes as the same message; once changed, it is a new one", async () => {
		await sendNow([home]);
		await settle(() => sends[0]!.drop());
		const first = sends[0]!.input;
		expect(first.resendOf).toBeUndefined();
		expect(compose().resendOf).toBe(first.sendId);

		await settle(() => {
			const { draft, resendOf } = compose();
			compose().closeCompose();
			send({ mode: "new", draft, attachments: [], resendOf });
		});
		expect(sends[1]!.input.sendId).not.toBe(first.sendId);
		expect(sends[1]!.input.resendOf).toBe(first.sendId);
		await settle(() => sends[1]!.drop());
		expect(compose().resendOf).toBe(first.sendId);

		act(() => compose().setDraft({ subject: "Plan B" }));
		expect(compose().resendOf).toBeUndefined();
	});

	test("a reload keeps the link to the first try, unless files were lost with it", async () => {
		const kept = () => (JSON.parse(localStorage.getItem(accountStorageKey("em-compose", home.key))!) as { state: { resendOf?: string } }).state.resendOf;
		await sendNow([home]);
		await settle(() => sends[0]!.drop());
		expect(kept()).toBe(sends[0]!.input.sendId);
		act(() => compose().addAttachments([{ filename: "a.txt", contentType: "text/plain", contentBase64: "YQ==", size: 1 }], { edit: false }));
		expect(compose().resendOf).toBe(sends[0]!.input.sendId);
		expect(kept()).toBeUndefined();
	});

	test("a plain no stays a plain no", async () => {
		await sendNow([home]);
		await settle(() => sends[0]!.answer({ ok: false, error: "550 No such user", code: "not_sent" }));
		expect(last()).toMatchObject({ kind: "error", title: "550 No such user", description: "Your message is back in compose." });
		expect(compose()).toMatchObject({ open: true, resendOf: undefined });
	});

	test("with another message open, it waits behind Reopen", async () => {
		await sendNow([home]);
		act(() => void compose().openCompose("new", { subject: "Something else" }, { signature: false }));
		await settle(() => sends[0]!.drop());
		expect(last()).toMatchObject({ kind: "plain", title: "This message may have been sent", description: "Check Sent before you send it again." });
		expect(compose().draft.subject).toBe("Something else");
		act(() => last().action!.onClick({ preventDefault() {} }));
		expect(compose()).toMatchObject({ draft: { subject: "Plan" }, resendOf: sends[0]!.input.sendId });
	});

	test("in another mailbox by now, the notice says where it is", async () => {
		await sendNow([home, work]);
		await act(async () => setPick(work.key));
		await tick();
		await settle(() => sends[0]!.drop());
		expect(last()).toMatchObject({
			kind: "plain",
			title: "This message may have been sent",
			description: "It's back in compose in me@home.example. Check Sent before you send it again.",
		});
		expect(last().action?.label).toBe("Go there");
	});

	test("a tab that closed mid-send: the message comes back as maybe sent, and keeps its identity", async () => {
		const record = { until: 1, mode: "new", draft: message().draft, files: 0, account: home.key };
		const id = crypto.randomUUID();
		localStorage.setItem("em-compose-pending", JSON.stringify([{ ...record, id, sending: true }]));
		mount([home]);
		await tick();
		expect(last()).toMatchObject({ title: "This message may have been sent", description: "Check Sent before you send it again." });
		expect(compose()).toMatchObject({ open: true, draft: { subject: "Plan" }, resendOf: id });
		expect(sends).toHaveLength(0);
	});

	test.each([
		["it never left", { files: 0 }, "It's back in compose."],
		["it never left, with files", { files: 2 }, "Add the files again before you send it."],
		["its files are gone, so it is not the same message", { files: 2, sending: true }, "Check Sent before you send it again, and add the files again."],
		["it was a second try with files", { files: 1, resendOf: crypto.randomUUID() }, "Check Sent before you send it again, and add the files again."],
	])("a tab that closed, and %s: no link to the first try", async (_label, over, description) => {
		const record = { id: crypto.randomUUID(), until: 1, mode: "new", draft: message().draft, account: home.key, ...over };
		localStorage.setItem("em-compose-pending", JSON.stringify([record]));
		mount([home]);
		await tick();
		expect(compose()).toMatchObject({ open: true, draft: { subject: "Plan" }, resendOf: undefined });
		expect(last().description).toBe(description);
	});
});

describe("sending while offline", () => {
	const goOffline = () => {
		doorOpen = null;
		act(() => onlineManager.setOnline(false));
	};
	const knocked = async (times: number) => act(async () => void (await waitFor(() => expect(knocks.length).toBeGreaterThanOrEqual(times), { timeout: 4000 })));

	test("the message waits until Raven answers a knock, then goes once", async () => {
		goOffline();
		await sendNow([home, work]);
		expect(sends).toHaveLength(0);
		expect(last()).toMatchObject({ kind: "loading", title: "Waiting for a connection…", description: "From me@home.example" });

		await settle(() => onlineManager.setOnline(true));
		await knocked(2);
		expect(sends).toHaveLength(0);
		doorOpen = 502;
		await knocked(3);
		expect(sends).toHaveLength(0);

		doorOpen = 405;
		await act(async () => void (await waitFor(() => expect(sends).toHaveLength(1), { timeout: 4000 })));
		expect(new Set(knocks)).toEqual(new Set(["/api/mail/send"]));
		expect(last()).toMatchObject({ kind: "loading", title: "Sending…" });
		await settle(() => sends[0]!.answer(WENT));
		expect(last()).toMatchObject({ kind: "success", title: "Message sent" });
		expect(sends).toHaveLength(1);
	});

	test("online, it goes at once with no knock", async () => {
		await sendNow([home]);
		expect(sends).toHaveLength(1);
		expect(knocks).toEqual([]);
	});

	test("Cancel while it waits gives it back at once, and it never goes", async () => {
		goOffline();
		await sendNow([home]);
		await settle(() => last().action!.onClick({ preventDefault() {} }));
		expect(last()).toMatchObject({ kind: "plain", title: "Not sent", description: "It's back in compose." });
		expect(compose()).toMatchObject({ open: true, draft: { subject: "Plan" }, resendOf: undefined });
		doorOpen = 405;
		await settle(() => onlineManager.setOnline(true));
		await act(async () => void (await new Promise((r) => setTimeout(r, 1100))));
		expect(sends).toHaveLength(0);
		expect(posts).toEqual([]);
	});
});
