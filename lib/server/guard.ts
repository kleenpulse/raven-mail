import "server-only";
import type { z } from "zod";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ACCOUNT_HEADER, ACCOUNT_PARAM } from "@/lib/account-request";
import { getSession, isAccountKey, listSessions, renewSession, type MailSession } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";

export class HttpError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly code = "error",
	) {
		super(message);
	}
}

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export function json(data: unknown, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	for (const [k, v] of Object.entries(NO_STORE)) headers.set(k, v);
	return Response.json(data, { ...init, headers });
}

async function namedAccount(request?: Request): Promise<string | null> {
	const named = (await headers()).get(ACCOUNT_HEADER) ?? (request ? new URL(request.url).searchParams.get(ACCOUNT_PARAM) : null);
	if (named !== null && !isAccountKey(named)) throw new HttpError(400, "That isn't a mailbox Raven knows.", "bad_account");
	return named;
}

export async function resolveSession(named: string | null): Promise<MailSession> {
	const sessions = await listSessions();
	if (!sessions.length) throw new HttpError(401, "Not signed in.", "unauthorized");
	if (named === null && sessions.length > 1) {
		throw new HttpError(400, "This request doesn't say which mailbox it is for.", "account_required");
	}
	const session = named === null ? sessions[0] : sessions.find((s) => sessionKey(s) === named);
	if (!session) throw new HttpError(401, "Not signed in.", "unauthorized");
	return session;
}

export async function requireSession(account: unknown): Promise<MailSession> {
	const session = isAccountKey(account) ? await getSession(account) : null;
	if (!session) redirect("/login");
	return session;
}

export async function requireApiSession(request?: Request): Promise<MailSession> {
	const session = await resolveSession(await namedAccount(request));
	await renewSession(session);
	return session;
}

/**
 * Server Actions get an Origin check from Next; Route Handlers don't.
 * Browsers always send Origin on cross-site POSTs, so a mismatch = CSRF attempt.
 */
export function assertSameOrigin(request: Request): void {
	const origin = request.headers.get("origin");
	if (!origin) return;
	const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
	let originHost: string;
	try {
		originHost = new URL(origin).host;
	} catch {
		throw new HttpError(403, "Bad origin.", "forbidden");
	}
	if (!host || originHost !== host) throw new HttpError(403, "Cross-origin request blocked.", "forbidden");
}

async function readText(request: Request, maxBytes: number): Promise<string> {
	const tooBig = () => new HttpError(413, "This request is too big.", "too_big");
	if (Number(request.headers.get("content-length")) > maxBytes) throw tooBig();
	const reader = request.body?.getReader();
	if (!reader) return "";
	const decoder = new TextDecoder();
	let text = "";
	let bytes = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return text + decoder.decode();
		bytes += value.byteLength;
		if (bytes > maxBytes) {
			void reader.cancel().catch(() => undefined);
			throw tooBig();
		}
		text += decoder.decode(value, { stream: true });
	}
}

export async function readJson<T>(
	request: Request,
	schema: z.ZodType<T>,
	{ maxBytes }: { maxBytes?: number } = {},
): Promise<T> {
	const type = request.headers.get("content-type") ?? "";
	if (!type.toLowerCase().includes("application/json")) {
		throw new HttpError(415, "Expected application/json.", "unsupported_media_type");
	}
	let body: unknown;
	try {
		body = maxBytes === undefined ? await request.json() : JSON.parse(await readText(request, maxBytes));
	} catch (err) {
		if (err instanceof HttpError) throw err;
		throw new HttpError(400, "Malformed JSON.", "bad_request");
	}
	return parseWith(schema, body);
}

export function parseWith<T>(schema: z.ZodType<T>, input: unknown): T {
	const parsed = schema.safeParse(input);
	if (!parsed.success) {
		throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request.", "bad_request");
	}
	return parsed.data;
}

type Handler = (request: Request) => Promise<Response>;

/** Wraps a handler: CSRF guard on mutations, typed HttpErrors, no leaked internals. */
export function route(
	handler: Handler,
	{ fallback = "Something went wrong talking to the mail server." }: { fallback?: string } = {},
): Handler {
	return async (request) => {
		try {
			if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
			return await handler(request);
		} catch (err) {
			if (err instanceof HttpError) {
				return json({ ok: false, error: err.message, code: err.code }, { status: err.status });
			}
			console.error("[api]", err);
			return json({ ok: false, error: fallback, code: "internal" }, { status: 500 });
		}
	};
}
