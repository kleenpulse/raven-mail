import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { MailFolder, MailSummary } from "@/lib/mail/types";
import type { MessagesCache } from "@/lib/mail/cache-pages";

const errors: string[] = [];
mock.module("sonner", () => ({ toast: { error: (title: string) => void errors.push(title), success: () => {}, message: () => {} } }));

const server = { seen: false, flagFails: false };
let flagGate: Promise<void> = Promise.resolve();
let listGate: Promise<void> = Promise.resolve();
const calls = { messages: 0, folders: 0, flags: 0 };

const realActions = { ...(await import("@/lib/actions/mail")) };
mock.module("@/lib/actions/mail", () => ({
	...realActions,
	setFlagsAction: async (_account: string, input: { seen?: boolean }) => {
		calls.flags += 1;
		await flagGate;
		if (server.flagFails) return { ok: false, error: "The mail server said no." };
		if (input.seen !== undefined) server.seen = input.seen;
		return { ok: true, data: null };
	},
}));

const React = await import("react");
const { act, renderHook, waitFor } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { qk } = await import("@/lib/query-keys");
const { refreshFoldersSoon, useFolders, useMessages, useSetFlags } = await import("./use-mail");
const { useReadOnOpen } = await import("./use-read-on-open");

const EMAIL = "me@home.example";
const account = { key: "k", email: EMAIL, displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;
const realFetch = globalThis.fetch;

function row(uid: string, seen: boolean): MailSummary {
	return {
		uid,
		folder: "INBOX",
		subject: `Message ${uid}`,
		from: { address: "ada@x.example" },
		to: [{ address: EMAIL }],
		preview: "",
		date: "2026-12-01T10:00:00.000Z",
		flags: { seen, flagged: false, answered: false, draft: false },
		hasAttachments: false,
	};
}

function serverFolders(): MailFolder[] {
	return [{ path: "INBOX", name: "Inbox", delimiter: "/", specialUse: "\\Inbox", unread: server.seen ? 0 : 1, total: 2 }];
}

function gate(): { promise: Promise<void>; open: () => void } {
	let open = () => {};
	const promise = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { promise, open };
}

beforeEach(() => {
	Object.assign(server, { seen: false, flagFails: false });
	Object.assign(calls, { messages: 0, folders: 0, flags: 0 });
	errors.length = 0;
	flagGate = Promise.resolve();
	listGate = Promise.resolve();
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		if (url.startsWith("/api/mail/messages")) {
			calls.messages += 1;
			const seen = server.seen;
			await listGate;
			if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
			return jsonResponse({ ok: true, data: { messages: [row("2", seen), row("1", true)], count: 2 } });
		}
		if (url.startsWith("/api/mail/folders")) {
			calls.folders += 1;
			return jsonResponse({ ok: true, data: serverFolders() });
		}
		return jsonResponse({ ok: false, error: "unset" }, 500);
	}) as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

async function mount(opened?: MailSummary) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
	const wrapper = ({ children }: { children: React.ReactNode }) => (
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>{children}</AccountProvider>
		</QueryClientProvider>
	);
	const hook = renderHook(
		() => {
			const list = useMessages("INBOX");
			const folders = useFolders();
			const flags = useSetFlags();
			useReadOnOpen("INBOX", opened && { ...opened });
			return { list, folders, flags };
		},
		{ wrapper },
	);
	await waitFor(() => {
		expect(hook.result.current.list.data?.messages).toHaveLength(2);
		expect(hook.result.current.folders.data).toHaveLength(1);
	});
	const cachedRow = () =>
		client.getQueryData<MessagesCache>(qk.messages(EMAIL, "INBOX", ""))!.pages[0]!.messages.find((m) => m.uid === "2")!;
	const unread = () => client.getQueryData<MailFolder[]>(qk.folders(EMAIL))![0]!.unread;
	return { ...hook, client, cachedRow, unread };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("useSetFlags", () => {
	test("marking a message read asks the server once and loads no list again", async () => {
		const { result, cachedRow, unread } = await mount();
		expect([calls.messages, calls.folders]).toEqual([1, 1]);

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], seen: true }));
		await waitFor(() => expect(result.current.flags.isSuccess).toBe(true));
		await pause(30);

		expect(calls.flags).toBe(1);
		expect([calls.messages, calls.folders]).toEqual([1, 1]);
		expect(cachedRow().flags.seen).toBe(true);
		expect(unread()).toBe(0);
	});

	test("the row and the unread count change before the server answers", async () => {
		const { result, cachedRow, unread } = await mount();
		const held = gate();
		flagGate = held.promise;

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], seen: true }));
		await waitFor(() => expect(cachedRow().flags.seen).toBe(true));
		expect(unread()).toBe(0);
		expect(result.current.flags.isPending).toBe(true);

		held.open();
		await waitFor(() => expect(result.current.flags.isSuccess).toBe(true));
	});

	test("adding a star loads no list again", async () => {
		const { result, cachedRow } = await mount();

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], flagged: true }));
		await waitFor(() => expect(result.current.flags.isSuccess).toBe(true));
		await pause(30);

		expect([calls.messages, calls.folders]).toEqual([1, 1]);
		expect(cachedRow().flags.flagged).toBe(true);
	});

	test("taking a star off loads the list again, in case the folder only holds starred mail", async () => {
		const { result } = await mount();

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], flagged: false }));
		await waitFor(() => expect(result.current.flags.isSuccess).toBe(true));

		await waitFor(() => expect([calls.messages, calls.folders]).toEqual([2, 2]));
	});

	test("a refused change goes back and the list and folders load again", async () => {
		const { result, cachedRow, unread } = await mount();
		server.flagFails = true;

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], seen: true }));
		await waitFor(() => expect(result.current.flags.isError).toBe(true));
		await waitFor(() => expect([calls.messages, calls.folders]).toEqual([2, 2]));

		expect(cachedRow().flags.seen).toBe(false);
		expect(unread()).toBe(1);
		expect(errors).toEqual(["The mail server said no."]);
	});

	test("opening a mail marks it as read, once", async () => {
		const { rerender, cachedRow } = await mount(row("2", false));
		await waitFor(() => expect(server.seen).toBe(true));
		rerender();
		expect(cachedRow().flags.seen).toBe(true);
		expect(calls.flags).toBe(1);
	});

	test("a read mark nobody asked for goes back without a notice, and isn't tried again", async () => {
		server.flagFails = true;
		const { rerender, cachedRow } = await mount(row("2", false));
		await waitFor(() => expect(calls.flags).toBe(1));
		await waitFor(() => expect(cachedRow().flags.seen).toBe(false));
		rerender();
		await act(async () => pause(20));
		expect(errors).toEqual([]);
		expect(calls.flags).toBe(1);
	});

	test("a list that was loading when the change started loads again after it", async () => {
		const { result, client, cachedRow } = await mount();
		const held = gate();
		listGate = held.promise;
		void client.refetchQueries({ queryKey: qk.messages(EMAIL, "INBOX", "") });
		await waitFor(() => expect(calls.messages).toBe(2));

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], seen: true }));
		await waitFor(() => expect(result.current.flags.isSuccess).toBe(true));
		listGate = Promise.resolve();
		held.open();

		await waitFor(() => expect(calls.messages).toBe(3));
		await waitFor(() => expect(client.isFetching()).toBe(0));
		expect(cachedRow().flags.seen).toBe(true);
	});

	test("a refresh that lands mid-change with the old flags is corrected by one more load", async () => {
		const { result, client, cachedRow } = await mount();
		const held = gate();
		flagGate = held.promise;

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], seen: true }));
		await waitFor(() => expect(calls.flags).toBe(1));
		await act(() => client.refetchQueries({ queryKey: qk.messages(EMAIL, "INBOX", "") }));
		expect(calls.messages).toBe(2);
		expect(cachedRow().flags.seen).toBe(false);

		held.open();
		await waitFor(() => expect(calls.messages).toBe(3));
		await waitFor(() => expect(cachedRow().flags.seen).toBe(true));
	});
});

describe("refreshFoldersSoon", () => {
	test("several changes in a row load the folders once, after the last one", async () => {
		const { client } = await mount();
		expect(calls.folders).toBe(1);

		refreshFoldersSoon(client, EMAIL, 40);
		await pause(15);
		refreshFoldersSoon(client, EMAIL, 40);
		await pause(15);
		refreshFoldersSoon(client, EMAIL, 40);
		expect(calls.folders).toBe(1);

		await waitFor(() => expect(calls.folders).toBe(2));
		await pause(80);
		expect(calls.folders).toBe(2);
	});

	test("a load that comes due while another change waits for the server is skipped", async () => {
		const { result, client, unread } = await mount();
		const held = gate();
		flagGate = held.promise;

		act(() => result.current.flags.mutate({ folder: "INBOX", uids: ["2"], seen: true }));
		await waitFor(() => expect(calls.flags).toBe(1));
		refreshFoldersSoon(client, EMAIL, 20);
		await pause(90);

		expect(calls.folders).toBe(1);
		expect(unread()).toBe(0);

		held.open();
		await waitFor(() => expect(result.current.flags.isSuccess).toBe(true));
	});
});
