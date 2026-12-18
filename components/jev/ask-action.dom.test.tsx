import "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";
import type { AskTurn } from "@/components/jev/ask-store";
import type { AskAction, AskAnswer } from "@/lib/jev/ask/types";
import type { MessagesCache } from "@/lib/mail/cache-pages";
import type { MailFolder, MailSummary } from "@/lib/mail/types";

type Toast = { title: string; action?: { label: string; onClick: () => void } };
const toasts: Toast[] = [];
const errors: string[] = [];
const say = (title: string, options: { action?: Toast["action"] } = {}) => toasts.push({ title, action: options.action });
mock.module("sonner", () => ({
	toast: Object.assign(say, { error: (title: string) => errors.push(title), success: say, message: say, dismiss: () => {} }),
}));

type Deferred = {
	move: { kind: string; folder: string; uids: string[]; destination?: string };
	owner?: { account: string; email: string };
	onUndo?: () => void;
};
const deferred: Deferred[] = [];
mock.module("@/hooks/use-deferred-mail-action", () => ({
	useDeferredMailAction: () => ({
		defer: (move: Deferred["move"], options: { owner?: Deferred["owner"]; onUndo?: () => void } = {}) => {
			deferred.push({ move, owner: options.owner, onUndo: options.onUndo });
			return `deferred-${deferred.length}`;
		},
	}),
}));

type FlagCall = { folder: string; uids: string[]; seen?: boolean; flagged?: boolean };
const flagCalls: FlagCall[] = [];
const server = { flagFails: false, folders: [] as MailFolder[] | undefined };
const realMail = { ...(await import("@/hooks/use-mail")) };
mock.module("@/hooks/use-mail", () => ({
	...realMail,
	useFolders: () => ({ data: server.folders, isPending: server.folders === undefined }),
	useSetFlags: () => ({
		mutateAsync: async (input: FlagCall) => {
			if (server.flagFails) throw new Error("The mail server said no.");
			flagCalls.push(input);
		},
		mutate: (input: FlagCall) => {
			flagCalls.push(input);
		},
	}),
}));

const React = await import("react");
const { render, screen, cleanup, act, fireEvent, waitFor } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { AskActionPanel } = await import("./ask-action");
const { confirmOnEnter } = await import("./ask-confirm");
const { useAskStore } = await import("./ask-store");
const { qk } = await import("@/lib/query-keys");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const START = new Date("2026-12-18T10:00:00.000Z");
const folder = (path: string, specialUse: string): MailFolder => ({ path, name: path, delimiter: "/", specialUse, unread: 0, total: 0 }) as MailFolder;

function target(uid: number, subject = `Subject ${uid}`): AskAction["targets"][number] {
	return { folder: "INBOX", uid: String(uid), subject, from: { name: `Sender ${uid}`, address: `s${uid}@x.example` }, date: START.toISOString(), ageHours: 5 };
}

function makeTurn(action: AskAction, patch: Partial<AskTurn> = {}): AskTurn {
	const answer = {
		id: "a1",
		question: "archive all newsletters",
		headline: "Archive?",
		sentence: "",
		evidence: [],
		confidence: 1,
		followUps: [],
		searched: "Inbox",
		empty: false,
		narration: null,
		action,
	} as unknown as AskAnswer;
	return {
		id: "t1",
		question: "archive all newsletters",
		status: "done",
		stages: [],
		answer,
		owner: { account: home.key, email: home.email },
		at: START.getTime(),
		...patch,
	};
}

const asked: string[] = [];
let client = new QueryClient();

function Harness({ account }: { account: Account }) {
	const turn = useAskStore((s) => s.turns[0]);
	if (!turn?.answer?.action) return null;
	return (
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<AskActionPanel turn={turn} action={turn.answer.action} onAsk={(q) => asked.push(q)} onNavigate={() => {}} />
			</AccountProvider>
		</QueryClientProvider>
	);
}

function AskBox() {
	const [value, setValue] = React.useState("");
	return <input aria-label="Ask" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={confirmOnEnter} />;
}

async function showWhileTyping(action: AskAction) {
	render(
		<>
			<AskBox />
			<Harness account={home} />
		</>,
	);
	const box = screen.getByRole("textbox", { name: "Ask" }) as HTMLInputElement;
	box.focus();
	await act(async () => useAskStore.setState({ turns: [makeTurn(action)] }));
	return box;
}

const enter = (box: HTMLInputElement, init: { repeat?: boolean } = {}) => act(async () => fireEvent.keyDown(box, { key: "Enter", ...init }));

function show(action: AskAction, { account = home, patch = {} }: { account?: Account; patch?: Partial<AskTurn> } = {}) {
	useAskStore.setState({ turns: [makeTurn(action, patch)] });
	const view = render(<Harness account={account} />);
	return view;
}

const armed = () => act(async () => setSystemTime(new Date(Date.now() + 1000)));
const confirmButton = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => act(async () => fireEvent.click(confirmButton(name)));

beforeEach(() => {
	setSystemTime(START);
	client = new QueryClient();
	server.flagFails = false;
	server.folders = [folder("INBOX", "\\Inbox"), folder("Archive", "\\Archive")];
});

afterEach(() => {
	cleanup();
	useAskStore.setState({ turns: [] });
	toasts.length = 0;
	errors.length = 0;
	deferred.length = 0;
	flagCalls.length = 0;
	asked.length = 0;
});

describe("AskActionPanel", () => {
	test("confirm acts on exactly the rows that were previewed, for the mailbox that asked", async () => {
		const focusBefore = useAskStore.getState().focusNonce;
		show({ kind: "archive", targets: [target(1), target(2), target(3)], total: 3 });
		expect(screen.getByText("3 selected · 3 matches")).toBeTruthy();
		await armed();
		await press("Archive 3");
		expect(deferred).toHaveLength(1);
		expect(deferred[0]!.move).toEqual({ kind: "archive", folder: "INBOX", uids: ["1", "2", "3"], destination: "Archive" });
		expect(deferred[0]!.owner).toEqual({ account: home.key, email: home.email });
		expect(screen.getByText("Archived 3 emails")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Archive 3" })).toBeNull();
		expect(useAskStore.getState().focusNonce).toBe(focusBefore + 1);
	});

	test("a row left out is not touched, and can be put back", async () => {
		show({ kind: "trash", targets: [target(1), target(2, "Keep me"), target(3)], total: 3 });
		await armed();
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Leave out “Keep me”" })));
		expect(screen.getByText("2 selected · 3 matches")).toBeTruthy();
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Put back “Keep me”" })));
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Leave out “Keep me”" })));
		await press("Move 2 to Trash");
		expect(deferred[0]!.move).toEqual({ kind: "trash", folder: "INBOX", uids: ["1", "3"], destination: undefined });
		expect(screen.getByText("Moved 2 emails to Trash")).toBeTruthy();
	});

	test("over the cap the words say how many, and only the listed rows are acted on", async () => {
		const targets = Array.from({ length: 200 }, (_, i) => target(i + 1));
		show({ kind: "archive", targets, total: 431 });
		expect(screen.getByText("200 selected · first 200 of 431 matches")).toBeTruthy();
		expect(screen.getAllByRole("listitem")).toHaveLength(5);
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show all 200" })));
		expect(screen.getAllByRole("listitem")).toHaveLength(200);
		await armed();
		await press("Archive 200");
		expect(deferred[0]!.move.uids).toHaveLength(200);
		expect(screen.getByText("Archived 200 emails")).toBeTruthy();
		expect(screen.queryByText(/431/)).toBeNull();
	});

	test("undo from the queue opens the preview again", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 });
		await armed();
		await press("Archive 1");
		expect(screen.getByText("Archived 1 email")).toBeTruthy();
		await act(async () => deferred[0]!.onUndo?.());
		expect(confirmButton("Archive 1")).toBeTruthy();
	});

	test("a click in the first moment does nothing", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 });
		await press("Archive 1");
		expect(deferred).toHaveLength(0);
		expect(confirmButton("Archive 1")).toBeTruthy();
	});

	test("a list asked in another mailbox offers no action", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 }, { account: work });
		expect(screen.getByText("This list is from another mailbox.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Archive 1" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
		expect(deferred).toHaveLength(0);
	});

	test("a turn with no owner offers no action", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 }, { patch: { owner: undefined } });
		expect(screen.queryByRole("button", { name: "Archive 1" })).toBeNull();
	});

	test("an old list must be asked again", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 }, { patch: { at: START.getTime() - 16 * 60_000 } });
		await waitFor(() => expect(screen.getByText("This list is from earlier, so it may be out of date.")).toBeTruthy());
		expect(screen.queryByRole("button", { name: "Archive 1" })).toBeNull();
		await press("Ask again");
		expect(asked).toEqual(["archive all newsletters"]);
	});

	test("no Archive folder: says so and does nothing", async () => {
		server.folders = [folder("INBOX", "\\Inbox")];
		show({ kind: "archive", targets: [target(1)], total: 1 });
		await armed();
		await press("Archive 1");
		expect(errors).toEqual(["No Archive folder"]);
		expect(deferred).toHaveLength(0);
		expect(confirmButton("Archive 1")).toBeTruthy();
	});

	test("star skips a row that got its star since the preview, and undo leaves that star alone", async () => {
		const cached = (uid: string, flagged: boolean): MailSummary => ({
			uid,
			folder: "INBOX",
			subject: uid,
			from: { address: "ada@x.example" },
			to: [],
			preview: "",
			date: START.toISOString(),
			flags: { seen: true, flagged, answered: false, draft: false },
			hasAttachments: false,
		});
		const list: MessagesCache = { pages: [{ messages: [cached("1", false), cached("2", true)], count: 2 }], pageParams: [null] };
		client.setQueryData([...qk.messagesRoot(home.email), "INBOX", "list"], list);
		show({ kind: "star", targets: [target(1), target(2), target(3)], total: 3 });
		await armed();
		await press("Star 3");
		expect(flagCalls).toEqual([{ folder: "INBOX", uids: ["1", "3"], flagged: true }]);
		expect(screen.getByText("Starred 2 emails")).toBeTruthy();
		expect(toasts.at(-1)?.title).toBe("Starred 2 emails");
		await act(async () => toasts.at(-1)?.action?.onClick());
		expect(flagCalls.at(-1)).toEqual({ folder: "INBOX", uids: ["1", "3"], flagged: false });
		expect(confirmButton("Star 3")).toBeTruthy();
	});

	test("mark as read sets seen, and a failure leaves the preview open", async () => {
		show({ kind: "read", targets: [target(1), target(2)], total: 2 });
		await armed();
		server.flagFails = true;
		await press("Mark 2 as read");
		expect(flagCalls).toEqual([]);
		expect(confirmButton("Mark 2 as read")).toBeTruthy();
		server.flagFails = false;
		await press("Mark 2 as read");
		expect(flagCalls).toEqual([{ folder: "INBOX", uids: ["1", "2"], seen: true }]);
		expect(screen.getByText("Marked 2 emails as read")).toBeTruthy();
	});

	test("the rule link carries the wording and the action to the rules editor", async () => {
		show({ kind: "trash", targets: [target(1)], total: 1, ruleWording: "Emails from maya@northwind.example" });
		const link = screen.getByRole("link", { name: "Make this a rule" });
		expect(link.getAttribute("href")).toBe("/settings?s=rules&rule=Emails+from+maya%40northwind.example&action=trash");
	});

	test("the preview never takes focus from the Ask box, and typing a follow-up confirms nothing", async () => {
		const box = await showWhileTyping({ kind: "archive", targets: [target(1), target(2)], total: 2 });
		expect(confirmButton("Archive 2")).toBeTruthy();
		expect(document.activeElement).toBe(box);
		await armed();
		for (const typed of ["n", "no", "no "]) {
			await act(async () => {
				fireEvent.keyDown(document.activeElement!, { key: typed.at(-1) });
				fireEvent.change(box, { target: { value: typed } });
				fireEvent.keyUp(document.activeElement!, { key: typed.at(-1) });
			});
		}
		expect(document.activeElement).toBe(box);
		expect(box.value).toBe("no ");
		await enter(box);
		expect(deferred).toHaveLength(0);
		expect(confirmButton("Archive 2")).toBeTruthy();
	});

	test("Enter in the empty Ask box confirms once and leaves focus where it was", async () => {
		const focusBefore = useAskStore.getState().focusNonce;
		const box = await showWhileTyping({ kind: "archive", targets: [target(1), target(2)], total: 2 });
		expect(screen.getByText("Press Enter in the Ask box to confirm. You can undo it.")).toBeTruthy();
		await armed();
		await enter(box);
		await enter(box);
		expect(deferred).toHaveLength(1);
		expect(deferred[0]!.move.uids).toEqual(["1", "2"]);
		expect(screen.getByText("Archived 2 emails")).toBeTruthy();
		expect(document.activeElement).toBe(box);
		expect(useAskStore.getState().focusNonce).toBe(focusBefore);
	});

	test("Enter pressed again and again never confirms until the keys rest", async () => {
		const box = await showWhileTyping({ kind: "archive", targets: [target(1)], total: 1 });
		for (let i = 0; i < 6; i++) {
			await enter(box);
			await act(async () => setSystemTime(new Date(Date.now() + 200)));
		}
		expect(deferred).toHaveLength(0);
		await armed();
		await enter(box, { repeat: true });
		expect(deferred).toHaveLength(0);
		await enter(box);
		expect(deferred).toHaveLength(1);
	});

	test("Enter only confirms the newest list", async () => {
		const box = await showWhileTyping({ kind: "archive", targets: [target(1)], total: 1 });
		await act(async () => {
			const first = useAskStore.getState().turns[0]!;
			useAskStore.setState({ turns: [first, { id: "t2", question: "what did I miss?", status: "done", stages: [], at: Date.now() }] });
		});
		expect(screen.getByText("You can undo it.")).toBeTruthy();
		await armed();
		await enter(box);
		expect(deferred).toHaveLength(0);
		await press("Archive 1");
		expect(deferred).toHaveLength(1);
	});

	test("with nothing focused the confirm button takes focus", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 });
		expect(document.activeElement).toBe(confirmButton("Archive 1"));
	});

	test("while folders load, Archive waits and does not say the folder is missing", async () => {
		server.folders = undefined;
		show({ kind: "archive", targets: [target(1)], total: 1 });
		await armed();
		expect((confirmButton("Archive 1") as HTMLButtonElement).disabled).toBe(true);
		expect(screen.getByText("Finding your Archive folder…")).toBeTruthy();
		expect(errors).toEqual([]);
		expect(deferred).toHaveLength(0);
	});

	test("no rule wording, no rule link", async () => {
		show({ kind: "archive", targets: [target(1)], total: 1 });
		expect(screen.queryByRole("link", { name: "Make this a rule" })).toBeNull();
	});
});
