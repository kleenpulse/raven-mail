import { afterEach, describe, expect, test } from "bun:test";
import { APITimeoutError, AuthenticationError, RateLimitError } from "@typesafe-ai/sdk";
import { checkSubqKey, SUBQ_KEY_CHECK_PATH } from "./key-check";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

function answer(status: number, body: unknown) {
	const calls: { url: string; auth: string | null }[] = [];
	globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
		calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
		return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
	}) as typeof fetch;
	return calls;
}

describe("checkSubqKey", () => {
	test("asks an endpoint that checks the key, not the public model list", async () => {
		const calls = answer(200, { object: "list", data: [] });
		await checkSubqKey("https://api.subq.test", "sk-real", 1_000);
		expect(SUBQ_KEY_CHECK_PATH).not.toContain("models");
		expect(calls).toEqual([{ url: "https://api.subq.test/v1/files?limit=1", auth: "Bearer sk-real" }]);
	});

	test("a refused key throws AuthenticationError", async () => {
		answer(401, { error: { message: "Invalid API key.", type: "authentication_error", code: "invalid_api_key" } });
		await expect(checkSubqKey("https://api.subq.test", "sk-bogus", 1_000)).rejects.toBeInstanceOf(AuthenticationError);
	});

	test("a busy server is not a refusal", async () => {
		answer(429, { error: { message: "Slow down", code: "rate_limit_exceeded" } });
		await expect(checkSubqKey("https://api.subq.test", "sk-real", 1_000)).rejects.toBeInstanceOf(RateLimitError);
	});

	test("a slow server times out as a timeout", async () => {
		globalThis.fetch = ((_url: string, init?: RequestInit) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
			})) as typeof fetch;
		await expect(checkSubqKey("https://api.subq.test", "sk-real", 20)).rejects.toBeInstanceOf(APITimeoutError);
	});
});
