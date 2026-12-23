import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";

let loggedOut = 0;
let left: string[] = [];
let leavingDuring: readonly string[] = [];

mock.module("@/lib/actions/auth", () => ({
	logoutAction: () =>
		new Promise<void>(() => {
			loggedOut++;
		}),
	signOutAccountAction: async (account: string) => {
		const { useOtherMail } = await import("@/lib/mail/other-mail");
		leavingDuring = useOtherMail.getState().leaving;
		left.push(account);
	},
}));

mock.module("idb-keyval", () => ({
	get: async () => undefined,
	set: async () => undefined,
	del: async () => undefined,
	createStore: () => ({}),
}));

mock.module("sonner", () => ({ toast: Object.assign(() => undefined, { error: () => undefined, success: () => undefined }) }));

const { render, screen, cleanup, act, fireEvent, waitFor } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { AccountsProvider, AccountScope, useAccount } = await import("@/components/providers/account-provider");
const { useSignOut, useSignOutMailbox } = await import("./use-sign-out");
const { unbindAccount } = await import("@/lib/account-bind");
const { requestSwitch, setPick } = await import("@/lib/account-pick");
const { forgetOtherMail, useOtherMail } = await import("@/lib/mail/other-mail");
const { hideLifeCard, showAllLifeCards } = await import("@/lib/life/hidden");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const realFetch = globalThis.fetch;
let shown: string[] = [];

beforeEach(() => {
	loggedOut = 0;
	left = [];
	leavingDuring = [];
	shown = [];
	globalThis.fetch = (async () => jsonResponse({ ok: true })) as unknown as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = realFetch;
	setPick(null);
	unbindAccount();
	forgetOtherMail();
	showAllLifeCards();
	sessionStorage.clear();
});

function Probe() {
	const account = useAccount();
	const signOut = useSignOut();
	const signOutMailbox = useSignOutMailbox();
	shown.push(account.key);
	return (
		<div>
			<p data-testid="who">{account.email}</p>
			<button onClick={() => void signOut()}>all</button>
			<button onClick={() => void signOutMailbox(account)}>this one</button>
		</div>
	);
}

function mount() {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<NuqsTestingAdapter hasMemory>
				<AccountsProvider accounts={[home, work]} initial={home.key}>
					<AccountScope>
						<Probe />
					</AccountScope>
				</AccountsProvider>
			</NuqsTestingAdapter>
		</QueryClientProvider>,
	);
}

const hidden = () => Object.keys(localStorage).filter((key) => key.startsWith("raven-life-hidden"));

describe("signing out with several mailboxes", () => {
	test("parcel and booking numbers of hidden cards leave with their mailbox", async () => {
		hideLifeCard(home.key, "package:shop.example:1Z999");
		hideLifeCard(work.key, "flight:air.example:NW417");
		mount();
		fireEvent.click(screen.getByText("this one"));
		await waitFor(() => expect(hidden()).toEqual([`raven-life-hidden:v1:${work.key}`]));
		fireEvent.click(screen.getByText("all"));
		await waitFor(() => expect(loggedOut).toBe(1));
		expect(hidden()).toEqual([]);
	});

	test("signing out of all never shows another mailbox on the way out", async () => {
		mount();
		act(() => requestSwitch(work.key));
		expect(screen.getByTestId("who").textContent).toBe(work.email);
		shown = [];
		fireEvent.click(screen.getByText("all"));
		await waitFor(() => expect(loggedOut).toBe(1));
		expect(shown).not.toContain(home.key);
		expect(screen.queryByTestId("who")).toBeNull();
		expect(sessionStorage.getItem("raven-account")).toBeNull();
	});

	test("signing out of one moves to the next, and the one that leaves is not watched meanwhile", async () => {
		mount();
		fireEvent.click(screen.getByText("this one"));
		await waitFor(() => expect(left).toEqual([home.key]));
		expect(leavingDuring).toEqual([home.key]);
		expect(screen.getByTestId("who").textContent).toBe(work.email);
		expect(useOtherMail.getState().leaving).toEqual([home.key]);
	});
});
