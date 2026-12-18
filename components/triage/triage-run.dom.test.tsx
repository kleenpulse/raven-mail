import "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";
import type { MailFolder, MailMessage, MailSummary } from "@/lib/mail/types";

type Toast = { title: string; kind: "plain" | "error" | "success"; action?: { label: string; onClick: () => void } };
const toasts: Toast[] = [];
const say = (kind: Toast["kind"]) => (title: string, options: { action?: Toast["action"] } = {}) => toasts.push({ title, kind, action: options.action });
mock.module("sonner", () => ({
	toast: Object.assign(say("plain"), { error: say("error"), success: say("success"), message: say("plain"), dismiss: () => {} }),
}));

type Deferred = { move: { kind: string; folder: string; uids: string[]; destination?: string }; owner?: { account: string; email: string } };
const deferred: Deferred[] = [];
mock.module("@/hooks/use-deferred-mail-action", () => ({
	useDeferredMailAction: () => ({
		defer: (move: Deferred["move"], options: { owner?: Deferred["owner"] } = {}) => {
			deferred.push({ move, owner: options.owner });
			return `deferred-${deferred.length}`;
		},
	}),
}));

type FlagCall = { folder: string; uids: string[]; seen?: boolean; flagged?: boolean };
const flagCalls: FlagCall[] = [];
const server = {
	folders: [] as MailFolder[],
	inbox: [] as MailSummary[],
	headers: {} as Record<string, Record<string, string>>,
	unsubscribeFails: false,
};
const realMail = { ...(await import("@/hooks/use-mail")) };
mock.module("@/hooks/use-mail", () => ({
	...realMail,
	useFolders: () => ({ data: server.folders }),
	useMessages: () => ({ data: { messages: server.inbox, count: server.inbox.length }, isError: false }),
	useMessage: (folder: string, uid: string | null) => {
		const summary = server.inbox.find((m) => m.uid === uid);
		if (!summary) return { data: undefined };
		const message = { ...summary, cc: [], bcc: [], text: `Body of ${uid}`, html: "", attachments: [], headers: server.headers[summary.uid] ?? {} };
		return { data: message as unknown as MailMessage };
	},
	usePrefetchNeighbours: () => {},
	useSetFlags: () => ({
		mutateAsync: async (input: FlagCall) => {
			flagCalls.push(input);
		},
		mutate: (input: FlagCall) => {
			flagCalls.push(input);
		},
	}),
}));

const posts: { url: string; body: unknown }[] = [];
const realIntegrations = { ...(await import("@/hooks/use-integrations")) };
mock.module("@/hooks/use-integrations", () => ({
	...realIntegrations,
	postJson: async (_account: string, url: string, body: unknown) => {
		posts.push({ url, body });
		if (server.unsubscribeFails) throw new Error("The sender said no.");
		return null;
	},
}));

const realBlocks = { ...(await import("@/hooks/use-blocks")) };
mock.module("@/hooks/use-blocks", () => ({ ...realBlocks, useBlockedSender: () => () => false }));

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;

const React = await import("react");
const { render, screen, cleanup, act, fireEvent } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { TriageRun } = await import("./triage-run");
const { useRunStore } = await import("./run-store");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const START = new Date("2026-12-18T10:00:00.000Z");
const folder = (path: string, specialUse: string): MailFolder => ({ path, name: path, delimiter: "/", specialUse, unread: 0, total: 0 }) as MailFolder;

function mail(uid: number, over: Partial<MailSummary> & { seen?: boolean; flagged?: boolean } = {}): MailSummary {
	const { seen = false, flagged = false, ...rest } = over;
	return {
		uid: String(uid),
		folder: "INBOX",
		subject: `Subject ${uid}`,
		from: { name: `Sender ${uid}`, address: `s${uid}@x.example` },
		to: [{ address: home.email }],
		preview: `Preview ${uid}`,
		date: new Date(START.getTime() - uid * 60_000).toISOString(),
		flags: { seen, flagged, answered: false, draft: false },
		hasAttachments: false,
		messageId: `<m${uid}@x.example>`,
		...rest,
	};
}

const newsletter = (uid: number) => mail(uid, { subject: `Weekly digest ${uid}`, from: { name: `Digest ${uid}`, address: `news${uid}@list.example` } });
const person = (uid: number, over: Parameters<typeof mail>[1] = {}) => mail(uid, { subject: `Notes ${uid}`, ...over });

let client = new QueryClient();

function Harness({ account }: { account: Account }) {
	return (
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<TriageRun />
			</AccountProvider>
		</QueryClientProvider>
	);
}

async function start(account: Account = home) {
	const view = render(<Harness account={account} />);
	await act(async () => useRunStore.getState().start(account.key));
	await tick();
	return view;
}

const tick = (ms = 1000) => act(async () => setSystemTime(new Date(Date.now() + ms)));
const key = (k: string, init: { repeat?: boolean } = {}) => act(async () => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init }));
const move = async (k: string) => {
	await key(k);
	await tick();
};
const card = () => screen.queryByRole("article")?.getAttribute("aria-label") ?? null;
const pick = () => screen.getByText(/^Raven's pick:/).parentElement?.textContent;
const sent = () => ({ deferred: deferred.length, flags: flagCalls.length, posts: posts.length });
const NOTHING = { deferred: 0, flags: 0, posts: 0 };
const applyRun = async () => {
	await tick(2000);
	await key("Enter");
};

beforeEach(() => {
	setSystemTime(START);
	client = new QueryClient();
	server.folders = [folder("INBOX", "\\Inbox"), folder("Archive", "\\Archive")];
	server.inbox = [newsletter(1), person(2), person(3)];
	server.headers = {};
	server.unsubscribeFails = false;
});

afterEach(() => {
	cleanup();
	useRunStore.setState({ account: null });
	toasts.length = 0;
	deferred.length = 0;
	flagCalls.length = 0;
	posts.length = 0;
});

describe("TriageRun", () => {
	test("closed until started, then shows one email with a pick", async () => {
		render(<Harness account={home} />);
		expect(screen.queryByRole("dialog")).toBeNull();
		cleanup();
		await start();
		expect(card()).toBe("Email 1 of 3");
		expect(screen.getByRole("heading", { name: "Weekly digest 1" })).toBeTruthy();
		expect(screen.getByText("Body of 1")).toBeTruthy();
		expect(pick()).toBe("Raven's pick: Archive. Looks like a newsletter.");
		expect(sent()).toEqual(NOTHING);
	});

	test("every move is staged: nothing is sent until the run is applied", async () => {
		await start();
		await move("Enter");
		expect(card()).toBe("Email 2 of 3");
		expect(pick()).toBe("Raven's pick: Keep. Looks like it is from a person.");
		await move("r");
		await move("#");
		expect(card()).toBeNull();
		expect(screen.getByRole("heading", { name: /^3 emails in / })).toBeTruthy();
		expect(screen.getByText(/Raven picked the same move as you 1 out of 3 times\./)).toBeTruthy();
		expect(
			screen.getByText(
				"Nothing has changed yet. Emails you keep or mark Reply later will be marked as read. Archive, Trash, read and star can be undone after you apply.",
			),
		).toBeTruthy();
		expect(sent()).toEqual(NOTHING);

		await applyRun();
		expect(deferred).toEqual([
			{ move: { kind: "archive", folder: "INBOX", uids: ["1"], destination: "Archive", threadIds: undefined }, owner: { account: home.key, email: home.email } },
			{ move: { kind: "trash", folder: "INBOX", uids: ["3"], threadIds: undefined }, owner: { account: home.key, email: home.email } },
		] as unknown as Deferred[]);
		expect(flagCalls).toEqual([
			{ folder: "INBOX", uids: ["2"], seen: true },
			{ folder: "INBOX", uids: ["2"], flagged: true },
		]);
		expect(posts).toEqual([]);
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(useRunStore.getState().account).toBeNull();
	});

	test("a fast Enter on the summary applies nothing", async () => {
		server.inbox = [newsletter(1)];
		await start();
		await key("Enter");
		expect(screen.getByRole("heading", { name: /^1 email in / })).toBeTruthy();
		expect(screen.getByText("Nothing has changed yet. Archive, Trash, read and star can be undone after you apply.")).toBeTruthy();
		await key("Enter");
		await key("Enter");
		expect(sent()).toEqual(NOTHING);
		expect(screen.getByRole("button", { name: /^Apply 1 move/ })).toBeTruthy();
		await applyRun();
		expect(deferred).toHaveLength(1);
	});

	test("Enter at a steady pace through the last card never applies the run", async () => {
		await start();
		for (let i = 0; i < 10; i++) {
			await key("Enter");
			await tick(1000);
		}
		expect(screen.getByRole("heading", { name: /^3 emails in / })).toBeTruthy();
		expect(sent()).toEqual(NOTHING);
		await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Apply 3 moves/ })));
		expect(sent()).toEqual(NOTHING);
		await tick(600);
		await key("Enter");
		expect(deferred).toHaveLength(1);
	});

	test("the summary opened with Escape listens sooner", async () => {
		await start();
		await move("e");
		await key("Escape");
		await tick(700);
		await key("Enter");
		expect(deferred).toHaveLength(1);
	});

	test("a held key and a key in a card's first moment do nothing", async () => {
		await start();
		await key("Enter", { repeat: true });
		await key("e", { repeat: true });
		expect(card()).toBe("Email 1 of 3");
		await key("e");
		expect(card()).toBe("Email 2 of 3");
		await key("e");
		await key("k");
		expect(card()).toBe("Email 2 of 3");
		await tick();
		await key("k");
		expect(card()).toBe("Email 3 of 3");
	});

	test("Back takes the last move away", async () => {
		await start();
		await move("#");
		await move("#");
		expect(card()).toBe("Email 3 of 3");
		await move("z");
		await move("Backspace");
		expect(card()).toBe("Email 1 of 3");
		await move("z");
		expect(card()).toBe("Email 1 of 3");
		await move("k");
		await move("k");
		await move("k");
		await applyRun();
		expect(deferred).toEqual([]);
		expect(flagCalls).toEqual([{ folder: "INBOX", uids: ["1", "2", "3"], seen: true }]);
	});

	test("Escape: closes an empty run, shows the summary of a started one, and steps back from the summary", async () => {
		await start();
		await key("Escape");
		expect(screen.queryByRole("dialog")).toBeNull();
		cleanup();

		await start();
		await move("e");
		await key("Escape");
		expect(screen.getByText("Run so far")).toBeTruthy();
		expect(screen.getByRole("heading", { name: /^1 email in / })).toBeTruthy();
		await tick();
		await key("Escape");
		expect(card()).toBe("Email 2 of 3");
		expect(sent()).toEqual(NOTHING);
	});

	test("Drop them closes the run and sends nothing", async () => {
		await start();
		await move("#");
		await move("#");
		await move("#");
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Drop them" })));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(sent()).toEqual(NOTHING);
	});

	test("Unsubscribe is offered only for one-click senders, and is never the pick", async () => {
		server.headers = { "1": { "list-unsubscribe": "<https://list.example/u/1>, <mailto:leave@list.example>" } };
		await start();
		expect(screen.queryByRole("button", { name: /^Unsubscribe/ })).toBeNull();
		await key("u");
		expect(card()).toBe("Email 1 of 3");
		cleanup();
		useRunStore.setState({ account: null });

		server.headers = { "1": { "list-unsubscribe": "<https://list.example/u/1>", "list-unsubscribe-post": "List-Unsubscribe=One-Click" } };
		await start();
		expect(screen.getByRole("button", { name: /^Unsubscribe/ })).toBeTruthy();
		expect(pick()).toBe("Raven's pick: Archive. Looks like a newsletter.");
		await move("u");
		expect(posts).toEqual([]);
		await key("Escape");
		expect(screen.getByText("Unsubscribe from Digest 1.")).toBeTruthy();
		expect(screen.getByText(/This can.t be undone\./)).toBeTruthy();
		await tick();
		await key("Enter");
		expect(posts).toEqual([{ url: "/api/mail/unsubscribe", body: { folder: "INBOX", uid: "1" } }]);
		expect(deferred.map((d) => d.move)).toEqual([{ kind: "archive", folder: "INBOX", uids: ["1"], destination: "Archive", threadIds: undefined }] as unknown as Deferred["move"][]);
		expect(toasts.map((t) => t.title)).toEqual(["Unsubscribed from 1 sender"]);
	});

	test("a refused unsubscribe leaves that email in the Inbox and says so", async () => {
		server.headers = { "1": { "list-unsubscribe": "<https://list.example/u/1>", "list-unsubscribe-post": "List-Unsubscribe=One-Click" } };
		server.unsubscribeFails = true;
		await start();
		await move("u");
		await key("Escape");
		await tick();
		await key("Enter");
		expect(posts).toHaveLength(1);
		expect(deferred).toEqual([]);
		expect(toasts).toEqual([{ title: "Couldn't unsubscribe from Digest 1", kind: "error", action: undefined }]);
	});

	test("read and star can be undone, for the rows the run changed and no others", async () => {
		server.inbox = [person(1), person(2, { seen: true, flagged: true }), person(3, { seen: true })];
		await start();
		await move("r");
		await move("r");
		await move("k");
		await applyRun();
		expect(flagCalls).toEqual([
			{ folder: "INBOX", uids: ["1"], seen: true },
			{ folder: "INBOX", uids: ["1"], flagged: true },
		]);
		const undo = toasts.find((t) => t.action?.label === "Undo");
		expect(undo?.title).toBe("1 marked as read, 1 starred");
		await act(async () => undo!.action!.onClick());
		expect(flagCalls.slice(2)).toEqual([
			{ folder: "INBOX", uids: ["1"], seen: false },
			{ folder: "INBOX", uids: ["1"], flagged: false },
		]);
	});

	test("no Archive folder: archive is not offered and the pick falls back to Keep", async () => {
		server.folders = [folder("INBOX", "\\Inbox")];
		await start();
		expect(pick()).toBe("Raven's pick: Keep. Looks like a newsletter.");
		expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
		await key("e");
		expect(card()).toBe("Email 1 of 3");
	});

	test("switching mailbox in the middle of a run closes it and sends nothing", async () => {
		const view = await start();
		await move("#");
		await move("e");
		await act(async () => view.rerender(<Harness account={work} />));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(useRunStore.getState().account).toBeNull();
		expect(sent()).toEqual(NOTHING);
	});

	test("an empty Inbox says so", async () => {
		server.inbox = [];
		await start();
		expect(screen.getByRole("heading", { name: "Inbox zero" })).toBeTruthy();
		expect(card()).toBeNull();
	});

	test("Enter on a focused button presses that button only", async () => {
		await start();
		const keep = screen.getByRole("button", { name: /^Keep/ });
		keep.focus();
		await key("Enter");
		expect(card()).toBe("Email 1 of 3");
		await act(async () => fireEvent.click(keep));
		await tick();
		expect(card()).toBe("Email 2 of 3");
		await key("Escape");
		expect(screen.getByText("Keep")).toBeTruthy();
		expect(screen.queryByText("Archive")).toBeNull();
	});
});
