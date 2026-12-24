import { onlineManager } from "@tanstack/react-query";
import { withAccount } from "@/lib/account-request";
import type { SendReminder } from "@/lib/follow-ups/types";
import { fileAllowanceMb } from "@/lib/mail/inline-images";
import { SendCancelled, SendUnsure } from "@/lib/mail/pending-send";
import type { ComposeDraft } from "@/lib/mail/types";

export type SendRequest = { draft: ComposeDraft; draftUid?: string; sendId: string; resendOf?: string };
export type SendReceipt = { messageId: string; reminder?: SendReminder };

const SEND_URL = "/api/mail/send";
const KNOCK_MS = 10_000;
const KNOCK_AGAIN_MS = 1_000;

type Body = { ok?: unknown; data?: SendReceipt; error?: string; code?: string } | null;

export const tooBigToSend = () =>
	new Error(`This message is too big to send. Its files can add up to about ${fileAllowanceMb()} MB.`);

export function waitsForConnection(): boolean {
	return !process.env.RAVEN_DESKTOP_BUILD && !onlineManager.isOnline();
}

async function reachable(): Promise<boolean> {
	try {
		const res = await fetch(SEND_URL, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(KNOCK_MS) });
		return res.status < 500;
	} catch {
		return false;
	}
}

export async function untilReachable(signal: AbortSignal): Promise<void> {
	const cancelled = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new SendCancelled())));
	while (!(await Promise.race([reachable(), cancelled]))) {
		await Promise.race([new Promise((resolve) => setTimeout(resolve, KNOCK_AGAIN_MS)), cancelled]);
	}
}

export async function postSend(account: string, request: SendRequest): Promise<SendReceipt> {
	let status: number;
	let body: Body;
	try {
		const res = await fetch(SEND_URL, {
			method: "POST",
			headers: withAccount(account, { "Content-Type": "application/json" }),
			body: JSON.stringify(request),
		});
		status = res.status;
		body = (await res.json().catch(() => null)) as Body;
	} catch {
		throw new SendUnsure();
	}
	if (body?.ok === true && body.data) return body.data;
	if (body?.code === "cancelled") throw new SendCancelled();
	if (body?.code === "not_sent") throw new Error(body.error);
	if (status === 413) throw tooBigToSend();
	if (status >= 400 && status < 500) throw new Error(body?.error ?? `Raven couldn't send this message (${status}).`);
	throw new SendUnsure();
}
