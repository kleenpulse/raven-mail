import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";
import type { Account } from "@/components/providers/account-provider";
import type { DesktopAskHandoff, RavenDesktop } from "@/lib/desktop/bridge";

const asked: { question: string; mailbox: string }[] = [];
const ask = async (question: string) => {
	asked.push({ question, mailbox: document.querySelector('[data-testid="who"]')?.textContent ?? "" });
};
mock.module(path.resolve(import.meta.dir, "../jev/use-ask.ts"), () => ({ useAsk: () => ask }));

const { render, screen, cleanup, act, waitFor } = await import("@testing-library/react");
const { AccountsProvider, AccountScope, useAccount } = await import("@/components/providers/account-provider");
const { DesktopAsk } = await import("./desktop-ask");
const { setPick } = await import("@/lib/account-pick");
const { unbindAccount } = await import("@/lib/account-bind");
const { takeAsk } = await import("@/desktop/bar");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "a914AqywLh1lHeV4gfVZQ0", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "b914AqywLh1lHeV4gfVZQ0", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const realFetch = globalThis.fetch;
let pending: { account: string; question: string; at: number } | null = null;
let takes: string[] = [];
let listeners = new Set<() => void>();

function Who() {
	const account = useAccount();
	return <p data-testid="who">{account.email}</p>;
}

function mount(accounts: Account[] = [home, work]) {
	render(
		<NuqsTestingAdapter hasMemory>
			<AccountsProvider accounts={accounts} initial={home.key}>
				<AccountScope>
					<Who />
					<DesktopAsk />
				</AccountScope>
			</AccountsProvider>
		</NuqsTestingAdapter>,
	);
}

const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));

async function fromBar(account: string, question: string) {
	pending = { account, question, at: Date.now() };
	await act(async () => {
		for (const listener of listeners) listener();
		await new Promise((resolve) => setTimeout(resolve, 20));
	});
}

beforeEach(() => {
	asked.length = 0;
	pending = null;
	takes = [];
	listeners = new Set();
	globalThis.fetch = (async () => jsonResponse({ ok: true })) as unknown as typeof fetch;
	const desktop: Pick<RavenDesktop, "ask"> = {
		ask: {
			take: async (account): Promise<DesktopAskHandoff | null> => {
				takes.push(account);
				const taken = takeAsk(pending, account, Date.now());
				pending = taken.pending;
				return taken.handoff;
			},
			onAsk: (callback) => {
				listeners.add(callback);
				return () => void listeners.delete(callback);
			},
		},
	};
	window.ravenDesktop = desktop as RavenDesktop;
});

afterEach(() => {
	cleanup();
	delete window.ravenDesktop;
	globalThis.fetch = realFetch;
	setPick(null);
	unbindAccount();
	sessionStorage.clear();
});

describe("DesktopAsk", () => {
	test("asks for a waiting question when the page comes up, and finds none", async () => {
		mount();
		await settle();
		expect(takes).toEqual([home.key]);
		expect(asked).toEqual([]);
	});

	test("a question from the bar for the open mailbox goes to Ask, once", async () => {
		mount();
		await settle();
		await fromBar(home.key, "who is waiting on me?");
		expect(asked).toEqual([{ question: "who is waiting on me?", mailbox: home.email }]);
		await fromBar(home.key, "anything from maya?");
		expect(asked).toHaveLength(2);
		expect(pending).toBeNull();
	});

	test("a question already waiting when the page loads is asked", async () => {
		pending = { account: home.key, question: "what did I miss?", at: Date.now() };
		mount();
		await settle();
		expect(asked).toEqual([{ question: "what did I miss?", mailbox: home.email }]);
	});

	test("a question for another mailbox switches to it first, then asks there", async () => {
		mount();
		await settle();
		await fromBar(work.key, "who is waiting on me?");
		await waitFor(() => expect(screen.getByTestId("who").textContent).toBe("me@work.example"));
		await waitFor(() => expect(asked).toEqual([{ question: "who is waiting on me?", mailbox: work.email }]));
		expect(takes).toEqual([home.key, home.key, work.key]);
	});

	test("a question for a mailbox that is not signed in is never asked", async () => {
		mount([home]);
		await settle();
		await fromBar(work.key, "who is waiting on me?");
		await settle();
		expect(asked).toEqual([]);
		expect(screen.getByTestId("who").textContent).toBe("me@home.example");
	});

	test("stops listening when it leaves the page", async () => {
		mount();
		await settle();
		cleanup();
		expect(listeners.size).toBe(0);
	});

	test("does nothing on the web, where there is no desktop app", async () => {
		delete window.ravenDesktop;
		mount();
		await settle();
		expect(takes).toEqual([]);
		expect(asked).toEqual([]);
	});

	test("does nothing in a desktop build from before the bar", async () => {
		window.ravenDesktop = {} as RavenDesktop;
		mount();
		await settle();
		expect(asked).toEqual([]);
	});
});
