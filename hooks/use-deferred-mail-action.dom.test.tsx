import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";
import type { MessagesCache } from "@/lib/mail/cache-pages";
import type { DeferredMove } from "@/lib/mail/deferred-actions";
import { qk } from "@/lib/query-keys";

const errors: string[] = [];
mock.module("sonner", () => ({
	toast: Object.assign(() => {}, { error: (title: string) => void errors.push(title), success: () => {}, loading: () => {}, dismiss: () => {} }),
}));

const realActions = { ...(await import("@/lib/actions/mail")) };
mock.module("@/lib/actions/mail", () => ({ ...realActions, moveMessagesAction: async () => ({ ok: true, data: null }) }));

const React = await import("react");
const { render, cleanup, act } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { showPage, touchScreen } = await import("@/test/helpers/phone");
const { commitMovesNow, useDeferredMailAction } = await import("./use-deferred-mail-action");

const account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev: { source: null, hint: null } } as unknown as Account;
const move: DeferredMove = { kind: "archive", folder: "INBOX", uids: ["41"], destination: "Archive" };
const realFetch = globalThis.fetch;
let posts: { url: string; keepalive: boolean; body: unknown }[] = [];
let answer = () => jsonResponse({ ok: true, data: null });
let defer: (move: DeferredMove) => void = () => {};

function Probe() {
	const run = useDeferredMailAction();
	React.useEffect(() => {
		defer = (next) => void run.defer(next);
	}, [run]);
	return null;
}

let client = new QueryClient();
const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));

async function archive() {
	render(
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<Probe />
			</AccountProvider>
		</QueryClientProvider>,
	);
	await act(async () => defer(move));
}

beforeEach(() => {
	posts = [];
	errors.length = 0;
	client = new QueryClient();
	answer = () => jsonResponse({ ok: true, data: null });
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		if (init.method !== "POST") return jsonResponse({ ok: true, data: null });
		posts.push({ url: String(url), keepalive: init.keepalive === true, body: JSON.parse(String(init.body)) });
		return answer();
	}) as unknown as typeof fetch;
});

afterEach(async () => {
	await act(async () => commitMovesNow());
	cleanup();
	touchScreen(false);
	showPage("visible");
	globalThis.fetch = realFetch;
});

describe("leaving Raven inside the undo window", () => {
	test("on a phone the archive is saved at once", async () => {
		touchScreen(true);
		await archive();
		expect(posts).toEqual([]);
		act(() => showPage("hidden"));
		await settle();
		expect(posts).toEqual([{ url: "/api/mail/actions", keepalive: true, body: move }]);
		expect(errors).toEqual([]);
	});

	test("if the server refuses, the user hears about it when they come back", async () => {
		touchScreen(true);
		answer = () => jsonResponse({ ok: false, error: "That folder is gone.", code: "missing" }, 404);
		await archive();
		act(() => showPage("hidden"));
		await settle();
		expect(errors).toEqual(["That folder is gone."]);
	});

	test("after a failure the row is back, and both folders, the counts and the Overview load again", async () => {
		touchScreen(true);
		answer = () => jsonResponse({ ok: false, error: "The connection dropped.", code: "bad_request" }, 400);
		const inbox = qk.messages(account.email, "INBOX", "");
		const reloaded = [inbox, qk.messages(account.email, "Archive", ""), qk.folders(account.email), [...qk.all(account.email), "overview", 7]];
		for (const key of reloaded) client.setQueryData(key, { pages: [{ messages: [{ uid: "41" }], count: 1 }], pageParams: [null] });
		const other = qk.messages(account.email, "Sent", "");
		client.setQueryData(other, { pages: [], pageParams: [] });

		await archive();
		expect(client.getQueryData<MessagesCache>(inbox)!.pages[0]!.messages).toEqual([]);
		expect(client.getQueryState(inbox)!.isInvalidated).toBe(false);
		act(() => showPage("hidden"));
		await settle();
		expect(client.getQueryData<MessagesCache>(inbox)!.pages[0]!.messages).toHaveLength(1);
		expect(reloaded.map((key) => client.getQueryState(key)!.isInvalidated)).toEqual([true, true, true, true]);
		expect(client.getQueryState(other)!.isInvalidated).toBe(false);
	});

	test("on a computer the undo window stays open", async () => {
		await archive();
		act(() => showPage("hidden"));
		await settle();
		expect(posts).toEqual([]);
	});
});
