import { APIConnectionError, APIError, APITimeoutError } from "@typesafe-ai/sdk";

export const SUBQ_KEY_CHECK_PATH = "/v1/files?limit=1";

export async function checkSubqKey(baseUrl: string, apiKey: string, timeout: number): Promise<void> {
	let res: Response;
	try {
		res = await fetch(`${baseUrl}${SUBQ_KEY_CHECK_PATH}`, {
			headers: { Authorization: `Bearer ${apiKey}` },
			signal: AbortSignal.timeout(timeout),
		});
	} catch (err) {
		if (err instanceof Error && err.name === "TimeoutError") throw new APITimeoutError(timeout, { cause: err });
		throw new APIConnectionError(undefined, { cause: err });
	}
	if (res.ok) return;
	const text = await res.text().catch(() => "");
	let body: unknown = text;
	try {
		body = JSON.parse(text);
	} catch {}
	throw APIError.fromResponse(res.status, body, res.headers);
}
