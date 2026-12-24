import { afterEach, describe, expect, test } from "bun:test";
import { ACCOUNT_HEADER } from "@/lib/account-request";
import { SendCancelled, SendUnsure } from "@/lib/mail/pending-send";
import { postSend } from "@/lib/mail/post-send";

const realFetch = globalThis.fetch;
const request = { draft: { to: "ada@example.com", subject: "Plan", text: "Hi" }, sendId: "11111111-1111-4111-8111-111111111111" };
let calls: { url: string; init: RequestInit }[] = [];

function server(answer: () => Response | Promise<Response>) {
	calls = [];
	globalThis.fetch = (async (url: string, init: RequestInit) => {
		calls.push({ url: String(url), init });
		return answer();
	}) as unknown as typeof fetch;
}

const failure = async () => {
	const err = await postSend("k", request).then(
		() => null,
		(e: unknown) => e as Error,
	);
	if (!err) throw new Error("expected it to fail");
	return err;
};

const refused = (status: number, code: string, error = "No.") => () => Response.json({ ok: false, error, code }, { status });
const early = (rest: string) => () => new Response(` ${rest}`, { status: 200, headers: { "content-type": "application/json" } });

afterEach(() => {
	globalThis.fetch = realFetch;
});

describe("postSend", () => {
	test("asks once, for the named mailbox, and hands back what the server said", async () => {
		const data = { messageId: "<m@x>", reminder: { ok: true, dueAt: "2026-12-27T09:00:00.000Z" } };
		server(() => Response.json({ ok: true, data }));
		expect(await postSend("k", request)).toEqual(data as never);
		expect(calls).toHaveLength(1);
		expect(calls[0]!.url).toBe("/api/mail/send");
		expect(calls[0]!.init.method).toBe("POST");
		expect(new Headers(calls[0]!.init.headers).get(ACCOUNT_HEADER)).toBe("k");
		expect(JSON.parse(String(calls[0]!.init.body))).toEqual(request);
	});

	test.each<[string, () => Response | Promise<Response>]>([
		["the connection drops", () => Promise.reject(new TypeError("Failed to fetch"))],
		["the answer breaks off", () => new Response('{"ok":tr', { status: 200 })],
		["the answer is a page, not Raven's", () => new Response("<html>sign in to the wifi</html>", { status: 200 })],
		["the server crashes", refused(500, "internal")],
		["the host gives up waiting", () => new Response("FUNCTION_INVOCATION_TIMEOUT", { status: 504 })],
		["the mail server never said yes or no", early('{"ok":false,"error":"No answer.","code":"unsure"}')],
		["the line drops after the early first byte", early("")],
	])("%s: it may have been sent, and nothing asks again", async (_label, answer) => {
		server(answer);
		expect(await failure()).toBeInstanceOf(SendUnsure);
		expect(calls).toHaveLength(1);
	});

	test.each<[string, () => Response, string]>([
		["the mail server refuses it", early('{"ok":false,"error":"550 No such user","code":"not_sent"}'), "550 No such user"],
		["signed out", refused(401, "unauthorized", "Not signed in."), "Not signed in."],
		["a wall in front of Raven", () => new Response("Forbidden", { status: 403 }), "Raven couldn't send this message (403)."],
	])("%s: a plain no", async (_label, answer, message) => {
		server(answer);
		const err = await failure();
		expect(err).not.toBeInstanceOf(SendUnsure);
		expect(err.message).toBe(message);
	});

	test("too big for the host: says how much fits", async () => {
		server(() => new Response("FUNCTION_PAYLOAD_TOO_LARGE", { status: 413 }));
		expect((await failure()).message).toMatch(/^This message is too big to send\. Its files can add up to about \d+ MB\.$/);
	});

	test("cancelled in time", async () => {
		server(early('{"ok":false,"error":"Not sent.","code":"cancelled"}'));
		expect(await failure()).toBeInstanceOf(SendCancelled);
	});
});
