import { afterEach, describe, expect, test } from "bun:test";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import {
	ACTIVE_COOKIE,
	activateSession,
	clearSession,
	decryptSession,
	encryptSession,
	getSession,
	isAccountKey,
	listSessions,
	needsRenewal,
	removeSession,
	RENEW_AFTER_MS,
	renewSession,
	SESSION_COOKIE,
	setSession,
} from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { accountCookie, makeSession, signIn } from "@/test/helpers/session";
import { cookieState } from "@/test/state";

const envVars = process.env as Record<string, string | undefined>;
const env = { secret: process.env.SESSION_SECRET, nodeEnv: envVars.NODE_ENV };

afterEach(() => {
	process.env.SESSION_SECRET = env.secret;
	if (env.nodeEnv === undefined) delete envVars.NODE_ENV;
	else envVars.NODE_ENV = env.nodeEnv;
});

/** Encrypt an arbitrary payload the way encryptSession does, with the current test secret. */
function sealRaw(payload: unknown): string {
	const key = createHash("sha256").update(process.env.SESSION_SECRET!.trim()).digest();
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	const data = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

describe("encryptSession / decryptSession", () => {
	test("round-trips", () => {
		const session = makeSession({ password: "hunter2 ✓" });
		expect(decryptSession(encryptSession(session))).toEqual(session);
	});

	test("token is base64url and never carries the password in clear", () => {
		const token = encryptSession(makeSession({ password: "super-secret-pw" }));
		expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
		expect(token).not.toContain("super-secret-pw");
		expect(Buffer.from(token, "base64url").toString("utf8")).not.toContain("super-secret-pw");
	});

	test("random IV per encryption", () => {
		const session = makeSession();
		expect(encryptSession(session)).not.toBe(encryptSession(session));
	});

	test.each([0, 12, 28, -1])("a flipped byte at %p → null", (at) => {
		const raw = Buffer.from(encryptSession(makeSession()), "base64url");
		raw[at < 0 ? raw.length + at : at]! ^= 0x01;
		expect(decryptSession(raw.toString("base64url"))).toBeNull();
	});

	test.each([
		["empty", ""],
		["short", randomBytes(28).toString("base64url")],
		["garbage", "not a token at all !!"],
		["random bytes", randomBytes(200).toString("base64url")],
	])("%s → null", (_, token) => {
		expect(decryptSession(token)).toBeNull();
	});

	test("truncated token → null", () => {
		expect(decryptSession(encryptSession(makeSession()).slice(0, -6))).toBeNull();
	});

	test.each([
		["missing email", { ...makeSession(), email: "" }],
		["missing imap.host", { ...makeSession(), imap: { port: 993, secure: true } }],
		["missing imap", { ...makeSession(), imap: undefined }],
		["missing smtp.host", { ...makeSession(), smtp: { host: "", port: 465, secure: true } }],
		["not an object", "just a string"],
		["null", null],
	])("authentic but invalid payload (%s) → null", (_, payload) => {
		expect(decryptSession(sealRaw(payload))).toBeNull();
	});

	test("valid hand-sealed payload decrypts (sanity for the case above)", () => {
		const session = makeSession();
		expect(decryptSession(sealRaw(session))).toEqual(session);
	});

	test("a different SESSION_SECRET can't open the cookie", () => {
		const token = encryptSession(makeSession());
		process.env.SESSION_SECRET = "a-completely-different-secret-0123456789";
		expect(decryptSession(token)).toBeNull();
	});

	test("secret is trimmed", () => {
		const token = encryptSession(makeSession());
		process.env.SESSION_SECRET = `  ${env.secret}\n`;
		expect(decryptSession(token)).not.toBeNull();
	});

	test("outside production a missing or short secret falls back to the dev key", () => {
		delete process.env.SESSION_SECRET;
		const token = encryptSession(makeSession());
		process.env.SESSION_SECRET = "too-short";
		expect(decryptSession(token)).not.toBeNull();
		process.env.SESSION_SECRET = env.secret;
		expect(decryptSession(token)).toBeNull();
	});

	test.each([
		["missing", undefined],
		["short", "x".repeat(31)],
		["whitespace-padded short", `  ${"x".repeat(30)}  `],
	])("production with a %s secret refuses to encrypt", (_, secret) => {
		envVars.NODE_ENV = "production";
		if (secret === undefined) delete process.env.SESSION_SECRET;
		else process.env.SESSION_SECRET = secret;
		expect(() => encryptSession(makeSession())).toThrow("SESSION_SECRET must be set");
	});

	test("production with a missing secret won't open cookies either", () => {
		const token = encryptSession(makeSession());
		envVars.NODE_ENV = "production";
		delete process.env.SESSION_SECRET;
		expect(decryptSession(token)).toBeNull();
	});

	test("production with a real secret works", () => {
		envVars.NODE_ENV = "production";
		const session = makeSession();
		expect(decryptSession(encryptSession(session))).toEqual(session);
	});
});

describe("getSession", () => {
	test("no cookie → null", async () => {
		expect(await getSession()).toBeNull();
	});

	test("reads and decrypts the session cookie", async () => {
		const session = makeSession();
		cookieState.set(SESSION_COOKIE, encryptSession(session));
		expect(await getSession()).toEqual(session);
	});

	test("tampered cookie → null", async () => {
		const raw = Buffer.from(encryptSession(makeSession()), "base64url");
		raw[raw.length - 1]! ^= 0x01;
		cookieState.set(SESSION_COOKIE, raw.toString("base64url"));
		expect(await getSession()).toBeNull();
		cookieState.set(SESSION_COOKIE, "garbage");
		expect(await getSession()).toBeNull();
	});

	test("ignores other cookies", async () => {
		cookieState.set("other", encryptSession(makeSession()));
		expect(await getSession()).toBeNull();
	});
});

describe("setSession / clearSession", () => {
	test("set writes a cookie getSession can read; clear removes it", async () => {
		const session = makeSession();
		await setSession(session);
		expect(cookieState.has(accountCookie(session))).toBe(true);
		expect(await getSession()).toEqual({ ...session, issuedAt: expect.any(Number) });
		await clearSession();
		expect(cookieState.size).toBe(0);
		expect(await getSession()).toBeNull();
	});
});

describe("renewal", () => {
	const day = RENEW_AFTER_MS;

	test("setSession stamps when the cookie was written", async () => {
		const before = Date.now();
		await setSession(makeSession());
		expect((await getSession())!.issuedAt).toBeGreaterThanOrEqual(before);
	});

	test("a cookie from before renewal shipped, with no stamp, needs renewal", () => {
		expect(needsRenewal(makeSession())).toBe(true);
	});

	test("renews once the cookie is a day old, not before", () => {
		const now = 1_800_000_000_000;
		expect(needsRenewal(makeSession({ issuedAt: now - day + 1 }), now)).toBe(false);
		expect(needsRenewal(makeSession({ issuedAt: now - day }), now)).toBe(true);
		expect(needsRenewal(makeSession({ issuedAt: now - 13 * day }), now)).toBe(true);
	});

	test("an old cookie is written again with a fresh stamp and the same mailbox", async () => {
		const session = makeSession({ issuedAt: Date.now() - 13 * day, jevKey: "k" });
		const old = encryptSession(session);
		cookieState.set(accountCookie(session), old);
		await renewSession(session);
		const renewed = await getSession();
		expect(cookieState.get(accountCookie(session))).not.toBe(old);
		expect(renewed!.issuedAt).toBeGreaterThan(session.issuedAt!);
		expect({ ...renewed, issuedAt: 0 }).toEqual({ ...session, issuedAt: 0 });
	});

	test("a fresh cookie is left alone", async () => {
		const session = makeSession({ issuedAt: Date.now() - 1000 });
		const token = encryptSession(session);
		cookieState.set(accountCookie(session), token);
		await renewSession(session);
		expect(cookieState.get(accountCookie(session))).toBe(token);
	});
});

describe("account jar", () => {
	const older = () => makeSession({ createdAt: 1_000 });
	const newer = () => makeSession({ createdAt: 2_000 });

	test("each mailbox has its own cookie, named after its key", async () => {
		const [a, b] = [older(), newer()];
		await setSession(a);
		await setSession(b);
		expect(accountCookie(a)).not.toBe(accountCookie(b));
		expect(decryptSession(cookieState.get(accountCookie(a))!)!.email).toBe(a.email);
		expect(decryptSession(cookieState.get(accountCookie(b))!)!.email).toBe(b.email);
	});

	test("lists every mailbox, oldest sign-in first, whatever order the cookies come in", async () => {
		const [a, b] = [older(), newer()];
		signIn(b);
		signIn(a);
		expect((await listSessions()).map((s) => s.email)).toEqual([a.email, b.email]);
	});

	test("a named mailbox is answered by its key; an unknown key by null", async () => {
		const [a, b] = [signIn(older()), signIn(newer())];
		expect((await getSession(sessionKey(b)))!.email).toBe(b.email);
		expect((await getSession(sessionKey(a)))!.email).toBe(a.email);
		expect(await getSession(sessionKey(makeSession()))).toBeNull();
	});

	test("with no name, the active mailbox answers; with no pointer, the oldest", async () => {
		const [a, b] = [signIn(older()), signIn(newer())];
		expect((await getSession())!.email).toBe(a.email);
		await activateSession(b);
		expect((await getSession())!.email).toBe(b.email);
	});

	test("the first mailbox written becomes active, and a second one doesn't take over", async () => {
		const [a, b] = [older(), newer()];
		await setSession(a);
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(a));
		await setSession(b);
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(a));
	});

	test("a pointer at a mailbox that is gone falls back to the oldest, and the next write repairs it", async () => {
		const [a, b] = [signIn(older()), signIn(newer())];
		cookieState.set(ACTIVE_COOKIE, sessionKey(makeSession()));
		expect((await getSession())!.email).toBe(a.email);
		await setSession(b);
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(b));
	});

	test("a cookie moved under another mailbox's name is ignored", async () => {
		const [a, b] = [older(), newer()];
		cookieState.set(accountCookie(a), encryptSession(b));
		expect(await listSessions()).toEqual([]);
		expect(await getSession(sessionKey(a))).toBeNull();
	});

	test("clearing removes every mailbox, the pointer and the old cookie, and nothing else", async () => {
		await setSession(older());
		await setSession(newer());
		cookieState.set(SESSION_COOKIE, encryptSession(makeSession()));
		cookieState.set("raven-mail-layout", "split");
		await clearSession();
		expect([...cookieState.keys()]).toEqual(["raven-mail-layout"]);
	});

	test("only a 22-character key names a mailbox", () => {
		expect(isAccountKey(sessionKey(makeSession()))).toBe(true);
		for (const bad of ["", "short", "a".repeat(23), "../../../../../../etc/x", `${"a".repeat(21)};`, null, undefined, 22]) expect(isAccountKey(bad)).toBe(false);
	});
});

describe("the single cookie from before the jar", () => {
	test("is read as the only mailbox, and as the active one", async () => {
		const session = makeSession();
		cookieState.set(SESSION_COOKIE, encryptSession(session));
		expect((await listSessions()).map((s) => s.email)).toEqual([session.email]);
		expect(await getSession(sessionKey(session))).toEqual(session);
	});

	test("moves into the jar the first time it is used, even when it is fresh", async () => {
		const session = makeSession({ issuedAt: Date.now() - 1000 });
		cookieState.set(SESSION_COOKIE, encryptSession(session));
		await renewSession(session);
		expect(cookieState.has(SESSION_COOKIE)).toBe(false);
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(session));
		expect({ ...(await getSession()), issuedAt: 0 }).toEqual({ ...session, issuedAt: 0 });
	});

	test("stays while it holds a different mailbox from the one being written", async () => {
		const [old, other] = [makeSession({ createdAt: 1_000 }), makeSession({ createdAt: 2_000 })];
		cookieState.set(SESSION_COOKIE, encryptSession(old));
		await setSession(other);
		expect(cookieState.has(SESSION_COOKIE)).toBe(true);
		expect((await listSessions()).map((s) => s.email)).toEqual([old.email, other.email]);
	});

	test("is dropped when it can't be read", async () => {
		cookieState.set(SESSION_COOKIE, "garbage");
		await setSession(makeSession());
		expect(cookieState.has(SESSION_COOKIE)).toBe(false);
	});
});

describe("removeSession", () => {
	const three = () => [1_000, 2_000, 3_000].map((createdAt) => signIn(makeSession({ createdAt })));

	test("takes one mailbox out and hands back the rest, oldest first", async () => {
		const [a, b, c] = three();
		const rest = await removeSession(sessionKey(b!));
		expect(rest.map((s) => s.email)).toEqual([a!.email, c!.email]);
		expect(cookieState.has(accountCookie(b!))).toBe(false);
	});

	test("removing the active mailbox points at the oldest one left", async () => {
		const [a, b] = three();
		cookieState.set(ACTIVE_COOKIE, sessionKey(a!));
		await removeSession(sessionKey(a!));
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(b!));
	});

	test("removing another mailbox leaves the pointer alone", async () => {
		const [a, , c] = three();
		cookieState.set(ACTIVE_COOKIE, sessionKey(c!));
		await removeSession(sessionKey(a!));
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(c!));
	});

	test("removing the last mailbox clears the pointer too", async () => {
		const only = signIn();
		cookieState.set(ACTIVE_COOKIE, sessionKey(only));
		expect(await removeSession(sessionKey(only))).toEqual([]);
		expect([...cookieState.keys()]).toEqual([]);
	});

	test("a mailbox still in the cookie from before the jar is removed with it", async () => {
		const old = makeSession({ createdAt: 1_000 });
		const kept = signIn(makeSession({ createdAt: 2_000 }));
		cookieState.set(SESSION_COOKIE, encryptSession(old));
		const rest = await removeSession(sessionKey(old));
		expect(rest.map((s) => s.email)).toEqual([kept.email]);
		expect(cookieState.has(SESSION_COOKIE)).toBe(false);
	});
});
