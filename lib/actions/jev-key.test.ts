import { describe, expect, test } from "bun:test";
import { AuthenticationError } from "@typesafe-ai/sdk";
import { removeJevKeyAction, removeSubqKeyAction, saveJevKeyAction, saveSubqKeyAction } from "@/lib/actions/jev-key";
import { decryptSession, type MailSession } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { fakeJev } from "@/test/helpers/jev";
import { accountCookie, makeSession, signIn as signInAs } from "@/test/helpers/session";
import { cookieState } from "@/test/state";

const KEY = "ts_live_0123456789abcdefWXYZ";
const NO_SUBQ = { source: null, hint: null, live: false };

let account = "";
let cookie = "";

function signIn(over: Partial<MailSession> = {}): MailSession {
	const session = signInAs(makeSession(over));
	account = sessionKey(session);
	cookie = accountCookie(session);
	return session;
}

const saved = () => decryptSession(cookieState.get(cookie) ?? "");

describe("saveJevKeyAction", () => {
	test("without a session it asks you to sign in and checks nothing", async () => {
		const result = await saveJevKeyAction(account, KEY);
		expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Sign in again") });
		expect(fakeJev.verifyKey).not.toHaveBeenCalled();
	});

	test.each([
		["short", "too short"],
		[`${"k".repeat(20)} ${"k".repeat(20)}`, "no spaces"],
		["k".repeat(300), "too long"],
	])("rejects a malformed key (%#) before calling TypeSafe", async (raw, message) => {
		signIn();
		const result = await saveJevKeyAction(account, raw);
		expect(result).toMatchObject({ ok: false, error: expect.stringContaining(message) });
		expect(fakeJev.verifyKey).not.toHaveBeenCalled();
		expect(saved()?.jevKey).toBeUndefined();
	});

	test("a key TypeSafe rejects is not saved", async () => {
		signIn();
		fakeJev.verifyKey.mockImplementation(async () => {
			throw new AuthenticationError(401, { message: "bad key" }, new Headers());
		});
		const result = await saveJevKeyAction(account, KEY);
		expect(result).toMatchObject({ ok: false, error: expect.stringContaining("didn't accept that key") });
		expect(saved()?.jevKey).toBeUndefined();
	});

	test("an accepted key is trimmed, saved in the session, and only its last four characters come back", async () => {
		const session = signIn();
		const result = await saveJevKeyAction(account, `  ${KEY}\n`);
		expect(fakeJev.verifyKey).toHaveBeenCalledWith(KEY);
		expect(result).toEqual({ ok: true, data: { source: "user", hint: "WXYZ", kage: false, live: true, subq: NO_SUBQ, savant: false } });
		expect(JSON.stringify(result)).not.toContain(KEY);
		expect(saved()).toMatchObject({ email: session.email, jevKey: KEY });
	});
});

describe("removeJevKeyAction", () => {
	test("drops the key and keeps the rest of the session", async () => {
		const session = signIn({ jevKey: KEY });
		const result = await removeJevKeyAction(account);
		expect(result).toEqual({ ok: true, data: { source: null, hint: null, kage: false, live: false, subq: NO_SUBQ, savant: false } });
		expect(saved()).toMatchObject({ email: session.email });
		expect(saved()?.jevKey).toBeUndefined();
	});

	test("falls back to the server key when there is one", async () => {
		signIn({ jevKey: KEY });
		fakeJev.enabled = true;
		expect(await removeJevKeyAction(account)).toEqual({ ok: true, data: { source: "server", hint: null, kage: false, live: true, subq: NO_SUBQ, savant: false } });
	});
});

describe("SubQ key actions", () => {
	const SUBQ = "sk-subq-0123456789abcdefQRST";

	test("an accepted SubQ key is saved beside the Jev key and turns on Savant", async () => {
		const session = signIn({ jevKey: KEY });
		const result = await saveSubqKeyAction(account, SUBQ);
		expect(fakeJev.verifyKey).toHaveBeenCalledWith(SUBQ);
		expect(result).toMatchObject({ ok: true, data: { source: "user", hint: "WXYZ", subq: { source: "user", hint: "QRST", live: true }, savant: true } });
		expect(JSON.stringify(result)).not.toContain(SUBQ);
		expect(saved()).toMatchObject({ email: session.email, jevKey: KEY, subqKey: SUBQ });
	});

	test("a key SubQ rejects is not saved and the message names SubQ", async () => {
		signIn();
		fakeJev.verifyKey.mockImplementation(async () => {
			throw new AuthenticationError(401, { message: "bad key" }, new Headers());
		});
		const result = await saveSubqKeyAction(account, SUBQ);
		expect(result).toMatchObject({ ok: false, error: expect.stringContaining("SubQ didn't accept that key") });
		expect(saved()?.subqKey).toBeUndefined();
	});

	test("removing the SubQ key keeps the Jev key and its status", async () => {
		signIn({ jevKey: KEY, subqKey: SUBQ });
		const result = await removeSubqKeyAction(account);
		expect(result).toMatchObject({ ok: true, data: { source: "user", hint: "WXYZ", subq: NO_SUBQ, savant: false } });
		expect(saved()).toMatchObject({ jevKey: KEY });
		expect(saved()?.subqKey).toBeUndefined();
	});

	test("removing the Jev key keeps the SubQ key in the status", async () => {
		signIn({ jevKey: KEY, subqKey: SUBQ });
		const result = await removeJevKeyAction(account);
		expect(result).toMatchObject({ ok: true, data: { source: null, subq: { source: "user", hint: "QRST" }, savant: true } });
	});
});
