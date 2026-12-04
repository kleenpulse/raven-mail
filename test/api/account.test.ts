import { describe, expect, test } from "bun:test";
import { POST as ACTIVE } from "@/app/api/account/active/route";
import { ACTIVE_COOKIE } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { cookieState } from "@/test/state";
import { call, readJson, req } from "../helpers/request";
import { makeSession, sessionCookie } from "../helpers/session";

type Err = { ok: false; code: string };

describe("POST /api/account/active", () => {
	const both = () => {
		const [a, b] = [makeSession({ createdAt: 1_000 }), makeSession({ createdAt: 2_000 })];
		return { a, b, cookie: `${sessionCookie(a)}; ${sessionCookie(b)}` };
	};
	const post = (cookie: string, account: string | null, over: { origin?: string | null } = {}) =>
		call(ACTIVE, req("/api/account/active", { method: "POST", session: null, account, headers: { cookie }, ...over }));

	test("points pages at the named mailbox", async () => {
		const { b, cookie } = both();
		const res = await post(cookie, sessionKey(b));
		expect(res.status).toBe(200);
		expect(cookieState.get(ACTIVE_COOKIE)).toBe(sessionKey(b));
	});

	test("a mailbox that isn't signed in can't be pointed at", async () => {
		const { cookie } = both();
		const res = await post(cookie, sessionKey(makeSession()));
		expect(res.status).toBe(401);
		expect(cookieState.has(ACTIVE_COOKIE)).toBe(false);
	});

	test("with two signed in, a request that names none is refused", async () => {
		const { cookie } = both();
		const res = await post(cookie, null);
		expect(res.status).toBe(400);
		expect((await readJson<Err>(res)).code).toBe("account_required");
	});

	test("another site can't move the pointer", async () => {
		const { b, cookie } = both();
		const res = await post(cookie, sessionKey(b), { origin: "https://evil.example" });
		expect(res.status).toBe(403);
		expect(cookieState.has(ACTIVE_COOKIE)).toBe(false);
	});
});
