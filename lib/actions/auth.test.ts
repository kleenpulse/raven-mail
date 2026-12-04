import { describe, expect, test } from "bun:test";
import { devLoginAction, loginAction, signOutAccountAction } from "@/lib/actions/auth";
import { MAX_MAILBOXES } from "@/lib/account-request";
import { ACTIVE_COOKIE, listSessions } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { accountCookie, makeSession, signIn } from "@/test/helpers/session";
import { cookieState } from "@/test/state";

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [name, value] of Object.entries(fields)) data.set(name, value);
	return data;
};

const custom = (email: string, host: string) =>
	form({ provider: "custom", email, password: "secret", imapHost: host, smtpHost: host, imapSecure: "on", smtpSecure: "on" });

describe("signOutAccountAction", () => {
	test("removes that mailbox and leaves the others signed in", async () => {
		const [a, b] = [signIn(makeSession({ createdAt: 1_000 })), signIn(makeSession({ createdAt: 2_000 }))];
		cookieState.set(ACTIVE_COOKIE, sessionKey(b));
		await signOutAccountAction(sessionKey(b));
		expect((await listSessions()).map((s) => s.email)).toEqual([a.email]);
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(a));
	});

	test("the last mailbox out sends the page to sign-in", async () => {
		const only = signIn();
		await expect(signOutAccountAction(sessionKey(only))).rejects.toThrow("NEXT_REDIRECT");
		expect(cookieState.has(accountCookie(only))).toBe(false);
		expect(cookieState.has(ACTIVE_COOKIE)).toBe(false);
	});

	test("something that is not a mailbox key changes nothing", async () => {
		const only = signIn();
		await signOutAccountAction("../../etc/passwd");
		expect(cookieState.has(accountCookie(only))).toBe(true);
	});
});

describe("loginAction with mailboxes already signed in", () => {
	test("refuses one more than the most Raven keeps", async () => {
		for (let i = 0; i < MAX_MAILBOXES; i++) signIn(makeSession({ createdAt: i }));
		const result = await loginAction(null, custom("extra@elsewhere.example", "mail.elsewhere.example"));
		expect(result.ok).toBe(false);
		expect(!result.ok && result.error).toContain(`${MAX_MAILBOXES} mailboxes`);
		expect(await listSessions()).toHaveLength(MAX_MAILBOXES);
	});

	test("refuses an address that is signed in through another server", async () => {
		const first = signIn(makeSession({ email: "me@work.example" }));
		const result = await loginAction(null, custom("Me@Work.example", "other.work.example"));
		expect(result.ok).toBe(false);
		expect(!result.ok && result.field).toBe("email");
		expect((await listSessions()).map((s) => s.email)).toEqual([first.email]);
	});
});

describe("devLoginAction", () => {
	test("each call adds another dev mailbox and shows it", async () => {
		const first = await devLoginAction();
		const second = await devLoginAction();
		expect(first.ok && first.data.email).toBe("dev@localhost");
		expect(second.ok && second.data.email).toBe("dev2@localhost");
		expect(await listSessions()).toHaveLength(2);
		expect(second.ok && cookieState.get(ACTIVE_COOKIE)).toBe(second.ok ? second.data.account : "");
	});

	test("stops at the most Raven keeps", async () => {
		for (let i = 0; i < MAX_MAILBOXES; i++) expect((await devLoginAction()).ok).toBe(true);
		expect((await devLoginAction()).ok).toBe(false);
	});
});
