import { jsonResponse, router } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Account } from "./account-provider";

const React = await import("react");
const { render, screen, cleanup, act, fireEvent, waitFor } = await import("@testing-library/react");
const { AccountsProvider, AccountScope, useAccount, useAccounts } = await import("./account-provider");
const { bindAccount, boundAccount, unbindAccount } = await import("@/lib/account-bind");
const { getPick, requestSwitch, setPick } = await import("@/lib/account-pick");
const { ACCOUNT_HEADER } = await import("@/lib/account-request");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { useQueryState } = await import("nuqs");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "k-home", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "k-work", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

const realFetch = globalThis.fetch;
let pointed: string[] = [];
let mounts = 0;
let opened: string[] = [];

beforeEach(() => {
	pointed = [];
	mounts = 0;
	opened = [];
	router.push.mockClear();
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		if (String(url) === "/api/account/active") pointed.push(new Headers(init.headers).get(ACCOUNT_HEADER) ?? "");
		return jsonResponse({ ok: true });
	}) as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = realFetch;
	setPick(null);
	unbindAccount();
	sessionStorage.clear();
	window.history.replaceState(null, "", "/");
});

function Probe() {
	const account = useAccount();
	const { accounts, switchTo } = useAccounts();
	const [note, setNote] = React.useState("");
	const [uid] = useQueryState("uid", { defaultValue: "" });
	const [section] = useQueryState("s", { defaultValue: "" });
	const [named] = useQueryState("acct", { defaultValue: "" });
	opened.push(`${account.key}:${uid}`);
	React.useEffect(() => {
		mounts++;
	}, []);
	return (
		<div>
			<p data-testid="who">{account.email}</p>
			<p data-testid="all">{accounts.map((a) => a.key).join(",")}</p>
			<p data-testid="uid">{uid}</p>
			<p data-testid="section">{section}</p>
			<p data-testid="named">{named}</p>
			<input aria-label="note" value={note} onChange={(e) => setNote(e.target.value)} />
			<button onClick={() => switchTo(work.key)}>to work</button>
			<button onClick={() => switchTo("k-nobody")}>to nobody</button>
		</div>
	);
}

const App = ({ accounts = [home, work], initial = home.key, url = "" }: { accounts?: Account[]; initial?: string; url?: string }) => (
	<NuqsTestingAdapter searchParams={url} hasMemory>
		<AccountsProvider accounts={accounts} initial={initial}>
			<AccountScope>
				<Probe />
			</AccountScope>
		</AccountsProvider>
	</NuqsTestingAdapter>
);

const who = () => screen.getByTestId("who").textContent;
const note = () => screen.getByLabelText("note") as HTMLInputElement;

describe("AccountsProvider", () => {
	test("shows the mailbox the server pointed at, and this tab keeps it", () => {
		render(<App initial={work.key} />);
		expect(who()).toBe(work.email);
		expect(boundAccount()).toBe(work.key);
		expect(getPick()).toBe(work.key);
		expect(sessionStorage.getItem("raven-account")).toBe(work.key);
		expect(pointed).toEqual([]);
	});

	test("switching shows the other mailbox, starts its screens fresh, and points new tabs at it", () => {
		render(<App />);
		fireEvent.change(note(), { target: { value: "typed in home" } });
		fireEvent.click(screen.getByText("to work"));
		expect(who()).toBe(work.email);
		expect(note().value).toBe("");
		expect(mounts).toBe(2);
		expect(boundAccount()).toBe(work.key);
		expect(pointed).toEqual([work.key]);
		expect(sessionStorage.getItem("raven-account")).toBe(work.key);
	});

	test("switching to the mailbox on screen, or to one that isn't signed in, does nothing", () => {
		render(<App initial={work.key} />);
		fireEvent.click(screen.getByText("to work"));
		fireEvent.click(screen.getByText("to nobody"));
		expect(who()).toBe(work.email);
		expect(mounts).toBe(1);
		expect(pointed).toEqual([]);
	});

	test("a reloaded tab goes back to its own mailbox, without moving the pointer", () => {
		sessionStorage.setItem("raven-account", work.key);
		render(<App initial={home.key} />);
		expect(who()).toBe(work.email);
		expect(boundAccount()).toBe(work.key);
		expect(pointed).toEqual([]);
	});

	test("a remembered mailbox that is no longer signed in is forgotten", () => {
		sessionStorage.setItem("raven-account", "k-gone");
		render(<App initial={home.key} />);
		expect(who()).toBe(home.email);
		expect(sessionStorage.getItem("raven-account")).toBe(home.key);
	});

	test("when the mailbox on screen is signed out elsewhere, the tab falls back to the server's choice", () => {
		const view = render(<App url="?uid=5" />);
		fireEvent.click(screen.getByText("to work"));
		view.rerender(<App accounts={[home]} initial={home.key} />);
		expect(who()).toBe(home.email);
		expect(screen.getByTestId("uid").textContent).toBe("");
		expect(boundAccount()).toBe(home.key);
		expect(screen.getByTestId("all").textContent).toBe(home.key);
	});

	test("the open message is dropped with the switch, so the other mailbox never sees its number", () => {
		render(<App url="?folder=Projects&uid=5&s=mail" />);
		expect(screen.getByTestId("uid").textContent).toBe("5");
		fireEvent.click(screen.getByText("to work"));
		expect(who()).toBe(work.email);
		expect(screen.getByTestId("uid").textContent).toBe("");
		expect(opened.filter((o) => o.startsWith(work.key))).toEqual([`${work.key}:`]);
		expect(screen.getByTestId("section").textContent).toBe("mail");
	});

	test("a reloaded tab keeps its own open message when it goes back to its mailbox", () => {
		sessionStorage.setItem("raven-account", work.key);
		render(<App initial={home.key} url="?uid=5" />);
		expect(who()).toBe(work.email);
		expect(screen.getByTestId("uid").textContent).toBe("5");
	});

	test("a switch asked for from a toast goes through the same door", () => {
		render(<App />);
		act(() => requestSwitch(work.key));
		expect(who()).toBe(work.email);
	});

	test("a switch with a link opens the link in the new mailbox, after the old address is cleared", async () => {
		render(<App url="?uid=5" />);
		act(() => requestSwitch(work.key, "/mail?uid=9"));
		expect(who()).toBe(work.email);
		expect(screen.getByTestId("uid").textContent).toBe("");
		await waitFor(() => expect(router.push.mock.calls).toEqual([["/mail?uid=9"]]));
		expect([...new Set(opened.filter((o) => o.startsWith(work.key)))]).toEqual([`${work.key}:`]);
	});

	test("a link for the mailbox on screen just opens", () => {
		render(<App url="?uid=5" />);
		act(() => requestSwitch(home.key, "/mail?uid=9"));
		expect(who()).toBe(home.email);
		expect(router.push.mock.calls).toEqual([["/mail?uid=9"]]);
		expect(pointed).toEqual([]);
	});

	test("a link for a mailbox that isn't signed in goes nowhere", () => {
		render(<App />);
		act(() => requestSwitch("k-nobody", "/mail?uid=9"));
		expect(who()).toBe(home.email);
		expect(router.push.mock.calls).toEqual([]);
	});

	test("a page loaded from a link that names a mailbox opens that mailbox and keeps the link's message", async () => {
		window.history.replaceState(null, "", "/?uid=5&acct=k-work");
		render(<App url="?uid=5&acct=k-work" />);
		expect(who()).toBe(work.email);
		expect(pointed).toEqual([work.key]);
		expect(screen.getByTestId("uid").textContent).toBe("5");
		await waitFor(() => expect(screen.getByTestId("named").textContent).toBe(""));
	});

	test("a link that names a mailbox beats the one this tab remembered", () => {
		sessionStorage.setItem("raven-account", home.key);
		window.history.replaceState(null, "", "/?acct=k-work");
		render(<App url="?acct=k-work" />);
		expect(who()).toBe(work.email);
	});

	test("a link that names a mailbox that is gone opens none of it", async () => {
		window.history.replaceState(null, "", "/?uid=5&acct=k-gone");
		render(<App url="?uid=5&acct=k-gone" />);
		expect(who()).toBe(home.email);
		await waitFor(() => expect(screen.getByTestId("uid").textContent).toBe(""));
		expect(screen.getByTestId("named").textContent).toBe("");
		expect(pointed).toEqual([]);
	});

	test("screens made for another mailbox wait until the stores are theirs", () => {
		bindAccount("k-other");
		render(<App />);
		expect(who()).toBe(home.email);
		expect(boundAccount()).toBe(home.key);
	});
});
