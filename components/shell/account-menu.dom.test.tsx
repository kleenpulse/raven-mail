import { jsonResponse } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import path from "node:path";
import type { Account } from "@/components/providers/account-provider";

const signedOut: string[] = [];
let signedOutAll = 0;
mock.module(path.resolve(import.meta.dir, "../../hooks/use-sign-out.ts"), () => ({
	useSignOut: () => async () => {
		signedOutAll += 1;
	},
	useSignOutMailbox: () => async (account: Account) => {
		signedOut.push(account.key);
	},
}));

const { render, screen, cleanup, fireEvent, waitFor } = await import("@testing-library/react");
const { AccountsProvider, AccountScope } = await import("@/components/providers/account-provider");
const { AccountMenu } = await import("./account-menu");
const { unbindAccount } = await import("@/lib/account-bind");
const { setPick } = await import("@/lib/account-pick");
const { MAX_MAILBOXES } = await import("@/lib/account-request");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const mailbox = (n: number): Account => ({ key: `k-${n}`, email: `me@box${n}.example`, displayName: `Box ${n}`, provider: "custom", jev });

const realFetch = globalThis.fetch;

beforeEach(() => {
	globalThis.fetch = (async () => jsonResponse({ ok: true })) as unknown as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = realFetch;
	signedOut.length = 0;
	signedOutAll = 0;
	setPick(null);
	unbindAccount();
	sessionStorage.clear();
});

async function openMenu(accounts: Account[]) {
	render(
		<NuqsTestingAdapter>
			<AccountsProvider accounts={accounts} initial={accounts[0]!.key}>
				<AccountScope>
					<AccountMenu />
				</AccountScope>
			</AccountsProvider>
		</NuqsTestingAdapter>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
	await screen.findByRole("menu");
}

const items = () => screen.getAllByRole("menuitem").map((el) => el.textContent ?? "");

describe("AccountMenu", () => {
	test("one mailbox: no list, an offer to add another, and a plain Sign out", async () => {
		await openMenu([mailbox(1)]);
		expect(screen.queryByText("Mailboxes")).toBeNull();
		expect(items()).toEqual(["Add a mailbox", "Settings", "What's new", "Take the tour", "Sign out"]);
		expect(screen.getByRole("menuitem", { name: "Add a mailbox" }).getAttribute("href")).toBe("/login?add");
	});

	test("several: each mailbox is listed, the open one marked, the others with their shortcut", async () => {
		await openMenu([mailbox(1), mailbox(2)]);
		expect(screen.getByText("Mailboxes")).toBeTruthy();
		const rows = screen.getAllByRole("menuitem").slice(0, 2);
		expect(rows[0]!.getAttribute("aria-current")).toBe("true");
		expect(rows[0]!.textContent).toContain("me@box1.example");
		expect(rows[1]!.getAttribute("aria-current")).toBeNull();
		expect(rows[1]!.textContent).toContain("me@box2.example");
		expect(rows[1]!.textContent).toMatch(/(Alt|⌥) 2$/);
	});

	test("picking another mailbox switches to it", async () => {
		await openMenu([mailbox(1), mailbox(2)]);
		fireEvent.click(screen.getAllByRole("menuitem")[1]!);
		await waitFor(() => expect(screen.getByRole("button", { name: "Account menu" }).textContent).toBe("B2"));
	});

	test("several: sign out of this one, or of all", async () => {
		await openMenu([mailbox(1), mailbox(2)]);
		fireEvent.click(screen.getByRole("menuitem", { name: "Sign out of this mailbox" }));
		expect(signedOut).toEqual(["k-1"]);
		expect(signedOutAll).toBe(0);
	});

	test("full: the offer to add is gone", async () => {
		await openMenu(Array.from({ length: MAX_MAILBOXES }, (_, i) => mailbox(i + 1)));
		expect(screen.queryByRole("menuitem", { name: "Add a mailbox" })).toBeNull();
		expect(items().at(-1)).toBe("Sign out of all");
	});
});
