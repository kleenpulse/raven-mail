import { router } from "@/test/dom";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Account } from "@/components/providers/account-provider";

const { render, cleanup, act } = await import("@testing-library/react");
const { AccountsProvider, AccountScope } = await import("@/components/providers/account-provider");
const { AndroidShell } = await import("./android-shell");
const { resetAndroidState } = await import("@/lib/android/state");
const { resetPrefs, setPref } = await import("@/lib/prefs/store");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { useComposeStore } = await import("@/lib/store/compose");
const phone = await import("@/test/helpers/phone");

const jev: Account["jev"] = { source: null, hint: null, kage: false, live: false, subq: { source: null, hint: null, live: false }, savant: false };
const home: Account = { key: "a914AqywLh1lHeV4gfVZQ0", email: "me@home.example", displayName: "Me", provider: "gmail", jev };
const work: Account = { key: "b914AqywLh1lHeV4gfVZQ0", email: "me@work.example", displayName: "Me at Work", provider: "custom", jev };

let calls: { method: string; options: unknown }[] = [];
let shell: ReturnType<typeof phone.installShell> | null = null;
let notices = "granted";
const open = (data: unknown) => shell?.open?.(data);

function installShell() {
	const answers: Record<string, unknown> = { shared: { name: "cat.jpg", type: "image/jpeg", last: true, data: btoa("cat") } };
	shell = phone.installShell((method) => (method === "info" ? { bridge: 1, version: "0.24.0", notices } : (answers[method] ?? { where: "downloads" })));
	calls = shell.calls;
}

function mount(accounts: Account[] = [home, work]) {
	render(
		<NuqsTestingAdapter hasMemory>
			<AccountsProvider accounts={accounts} initial={home.key}>
				<AccountScope>
					<AndroidShell />
				</AccountScope>
			</AccountsProvider>
		</NuqsTestingAdapter>,
	);
}

const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));
const watches = () => calls.filter((call) => call.method === "watch").map((call) => call.options as { enabled: boolean; minutes: number; accounts: string[]; hideOnLock: boolean });

beforeEach(() => {
	calls = [];
	shell = null;
	notices = "granted";
	resetPrefs();
	resetAndroidState();
});

afterEach(() => {
	act(() => useComposeStore.getState().closeCompose());
	cleanup();
	delete window.Capacitor;
});

describe("AndroidShell", () => {
	test("does nothing in a browser", async () => {
		mount();
		await settle();
		expect(calls).toEqual([]);
	});

	test("tells the shell which mailboxes to watch, every 15 minutes", async () => {
		installShell();
		mount();
		await settle();
		const last = watches().at(-1)!;
		expect(last.enabled).toBe(true);
		expect(last.minutes).toBe(15);
		expect(last.accounts).toEqual([home.key, work.key]);
	});

	test("the shell hears at once that mail must stay off the lock screen", async () => {
		installShell();
		mount();
		await settle();
		expect(watches().at(-1)!.hideOnLock).toBe(false);
		act(() => setPref("notify.hideOnLock", true));
		await settle();
		expect(watches().at(-1)!).toMatchObject({ enabled: true, hideOnLock: true });
	});

	test("the shell stops watching when the switch is off or Android says no", async () => {
		installShell();
		mount();
		await settle();
		act(() => setPref("notify.system", false));
		await settle();
		expect(watches().at(-1)!.enabled).toBe(false);

		cleanup();
		calls.length = 0;
		notices = "denied";
		resetPrefs();
		resetAndroidState();
		mount();
		await settle();
		expect(watches().at(-1)!.enabled).toBe(false);
	});

	test("a tapped notice opens its page without a reload, and odd paths are dropped", async () => {
		installShell();
		mount([home]);
		await settle();
		const before = router.push.mock.calls.length;
		act(() => open({ path: "/mail?folder=INBOX&uid=41" }));
		expect(router.push.mock.calls.at(-1)).toEqual(["/mail?folder=INBOX&uid=41"]);
		act(() => open({ path: "//evil.example/mail" }));
		act(() => open({ path: "https://evil.example/" }));
		expect(router.push.mock.calls.length).toBe(before + 1);
	});

	test("shared text opens compose, and never becomes part of an address", async () => {
		installShell();
		mount([home]);
		await settle();
		const before = router.push.mock.calls.length;
		act(() => open({ compose: "mailto:ada@example.com?subject=Hi%20there&body=One%0ATwo%20%26%20three" }));
		const { open: opened, draft } = useComposeStore.getState();
		expect(opened).toBe(true);
		expect(draft).toMatchObject({ to: "ada@example.com", subject: "Hi there" });
		expect(draft.text).toContain("One\nTwo & three");
		expect(router.push.mock.calls.length).toBe(before);
	});

	test("a shared photo opens a new mail, which waits until the photo is there", async () => {
		installShell();
		mount([home]);
		await settle();
		act(() => open({ compose: "mailto:?subject=cat.jpg", files: ["photo"] }));
		expect(useComposeStore.getState()).toMatchObject({ open: true, attachmentsLoading: true, offered: [] });
		await settle();
		expect(calls.filter((call) => call.method === "shared").map((call) => call.options)).toEqual([{ id: "photo", index: 0 }]);
		const { attachmentsLoading, offered, draft } = useComposeStore.getState();
		expect(attachmentsLoading).toBe(false);
		expect(offered.map((file) => [file.name, file.type, file.size])).toEqual([["cat.jpg", "image/jpeg", 3]]);
		expect(draft.subject).toBe("cat.jpg");
	});

	test("with a message half written, a shared photo stays on the phone until the user agrees", async () => {
		installShell();
		mount([home]);
		await settle();
		const store = () => useComposeStore.getState();
		const fetched = () => calls.filter((call) => call.method === "shared").length;
		act(() => {
			store().openCompose("new", undefined, { signature: false });
			store().setDraft({ text: "Dear Ada" });
			open({ compose: "mailto:", files: ["photo"] });
		});
		await settle();
		expect(store().draft.text).toBe("Dear Ada");
		expect(store().pendingOpen).not.toBeNull();
		expect(fetched()).toBe(0);

		act(() => store().answerPending(true));
		await settle();
		expect(fetched()).toBe(1);
		expect(store().draft.text).not.toContain("Dear Ada");
		expect(store().offered.map((file) => file.name)).toEqual(["cat.jpg"]);
	});

	test("a download goes to the phone instead of the page", async () => {
		installShell();
		mount([home]);
		await settle();
		const url = URL.createObjectURL(new Blob(["hi"], { type: "text/plain" }));
		const link = Object.assign(document.createElement("a"), { href: url, download: "notes.txt" });
		document.body.append(link);
		const click = new MouseEvent("click", { bubbles: true, cancelable: true });
		act(() => void link.dispatchEvent(click));
		expect(click.defaultPrevented).toBe(true);
		await settle();
		expect(calls.filter((call) => call.method === "file").map((call) => call.options)).toMatchObject([
			{ index: 0, last: true, open: false, name: "notes.txt", data: btoa("hi") },
		]);
		link.remove();
	});

	test("in a browser a download is left to the browser", async () => {
		mount([home]);
		await settle();
		const link = Object.assign(document.createElement("a"), { href: "blob:https://x/1", download: "notes.txt" });
		document.body.append(link);
		link.addEventListener("click", (event) => event.preventDefault());
		let seen = false;
		const look = (event: Event) => void (seen = event.defaultPrevented);
		document.addEventListener("click", look, { capture: true, once: true });
		act(() => void link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
		expect(seen).toBe(false);
		link.remove();
	});
});
